#!/usr/bin/env python3
from time import monotonic
import uuid

import flet as ft
import requests
from todoist_api_python.api import TodoistAPI

from app_version import (
    APP_BUILD_NUMBER,
    APP_VERSION,
    GITHUB_REPO_URL,
    format_version_label,
)
from categorizer import (
    CATEGORIES,
    DEFAULT_CATEGORY_ORDER,
    categorize_item,
    normalize_category_order,
    normalize_item_name,
    sort_tasks,
)
from emoji_enricher import add_product_emoji, has_emoji
from quantity import increment_item_quantity
from quick_add import (
    DEFAULT_QUICK_ADD_ITEMS,
    QuickAddItem,
    build_custom_emoji_map,
    chip_label,
    format_item_for_list,
    get_autocomplete_suggestions,
    normalize_quick_add_items,
)
from todoist_cleanup import delete_completed_subtasks
from todoist_config import (
    SHOPPING_TASK_ID_STORAGE_KEY,
    TOKEN_STORAGE_KEY,
    TodoistConfig,
    fetch_shopping_list_candidates,
    filter_candidates,
    flatten_paginator,
    load_env_config,
    resolve_todoist_config,
)

TODOIST_SYNC_URL = "https://api.todoist.com/api/v1/sync"
CATEGORY_ORDER_STORAGE_KEY = "einkaufsliste.category_order"
QUICK_ADD_STORAGE_KEY = "einkaufsliste.quick_add_items"
AUTO_SORT_STORAGE_KEY = "einkaufsliste.auto_sort"
AUTO_REFRESH_STORAGE_KEY = "einkaufsliste.auto_refresh"
AUTO_REFRESH_COOLDOWN_SECONDS = 3.0
MAX_SYNC_COMMANDS = 100


def parse_bool_pref(value, default: bool = False) -> bool:
    """Parse a persisted boolean preference value with a safe default."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return bool(value)
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in ("true", "1", "yes", "on"):
            return True
        if cleaned in ("false", "0", "no", "off"):
            return False
    return default


def should_trigger_auto_refresh(
    *,
    enabled: bool,
    configured: bool,
    busy: bool,
    dialog_open: bool,
    now: float,
    last_sync_at: float,
    cooldown_seconds: float = AUTO_REFRESH_COOLDOWN_SECONDS,
) -> bool:
    """Return True when a focus/resume event should trigger a silent Todoist refresh."""
    if not (enabled and configured) or busy or dialog_open:
        return False
    return (now - last_sync_at) >= cooldown_seconds


def add_task(api_client, shopping_task_id, shopping_item):
    try:
        return api_client.add_task(
            content=shopping_item,
            parent_id=shopping_task_id,
            priority=3,
        )
    except Exception as error:
        print(f"Error adding task: {error}")


def update_task_content(api_client, task_id, content):
    return api_client.update_task(task_id=task_id, content=content)


def get_tasks(api_client, shopping_task_id, raise_on_error=False):
    if api_client is None or not shopping_task_id:
        return []
    try:
        tasks = flatten_paginator(api_client.get_tasks())

        # Filter tasks that belong to the shopping list and preserve Todoist order
        shopping_tasks = [t for t in tasks if t.parent_id == shopping_task_id]
        return sorted(shopping_tasks, key=lambda t: getattr(t, "order", 0) or 0)
    except Exception as error:
        print(f"Error getting tasks: {error}")
        if raise_on_error:
            raise
        return []


def reorder_tasks_in_todoist(
    ordered_tasks,
    content_updates=None,
    session=None,
    api_token=None,
):
    if not ordered_tasks and not content_updates:
        return True

    token = (api_token if api_token is not None else load_env_config().api_token).strip()
    if session is None and not token:
        raise RuntimeError("Todoist API-Token ist nicht konfiguriert.")

    http = session or requests
    commands = []
    if content_updates:
        for task_id, new_content in content_updates.items():
            commands.append(
                {
                    "type": "item_update",
                    "uuid": str(uuid.uuid4()),
                    "args": {
                        "id": str(task_id),
                        "content": new_content,
                    },
                }
            )

    if ordered_tasks:
        commands.append(
            {
                "type": "item_reorder",
                "uuid": str(uuid.uuid4()),
                "args": {
                    "items": [
                        {"id": str(task.id), "child_order": index}
                        for index, task in enumerate(ordered_tasks, start=1)
                    ]
                },
            }
        )

    for start in range(0, len(commands), MAX_SYNC_COMMANDS):
        batch = commands[start : start + MAX_SYNC_COMMANDS]
        response = http.post(
            TODOIST_SYNC_URL,
            headers={"Authorization": f"Bearer {token}"},
            json={"commands": batch},
            timeout=15,
        )
        response.raise_for_status()
        sync_status = response.json().get("sync_status", {})
        for cmd in batch:
            status = sync_status.get(cmd["uuid"])
            if status != "ok":
                raise RuntimeError(f"Todoist {cmd['type']} failed: {status}")

    return True


def get_task(api_client, task_id):
    if api_client is None or not task_id:
        return None
    try:
        return api_client.get_task(task_id=task_id)
    except Exception as error:
        print(f"Error getting task: {error}")


def main(page: ft.Page):
    page.title = f"Einkaufsliste v{APP_VERSION}"
    title_text = ft.Ref[ft.Text]()
    task_input = ft.Ref[ft.TextField]()
    task_list = ft.Ref[ft.ListView]()
    time = None
    is_deleting_completed = False
    api_client: TodoistAPI | None = None
    api_client_token = ""

    def load_todoist_config() -> TodoistConfig:
        try:
            stored_token = page.client_storage.get(TOKEN_STORAGE_KEY)
            stored_task_id = page.client_storage.get(SHOPPING_TASK_ID_STORAGE_KEY)
        except Exception as error:
            print(f"Error loading Todoist config: {error}")
            stored_token = None
            stored_task_id = None
        return resolve_todoist_config(stored_token, stored_task_id)

    def save_todoist_config(token: str, task_id: str):
        try:
            page.client_storage.set(TOKEN_STORAGE_KEY, token)
            page.client_storage.set(SHOPPING_TASK_ID_STORAGE_KEY, task_id)
        except Exception as error:
            print(f"Error saving Todoist config: {error}")

    todoist_config = load_todoist_config()

    def get_api() -> TodoistAPI | None:
        nonlocal api_client, api_client_token
        token = todoist_config.api_token.strip()
        if not token:
            api_client = None
            api_client_token = ""
            return None
        if api_client is None or api_client_token != token:
            api_client = TodoistAPI(token)
            api_client_token = token
        return api_client

    def ensure_configured() -> bool:
        if todoist_config.is_complete:
            return True
        page.open(
            ft.SnackBar(
                ft.Text("Bitte zuerst Todoist-Token und Einkaufsliste einrichten.")
            )
        )
        open_todoist_settings_dialog()
        return False

    def load_category_order():
        try:
            stored = page.client_storage.get(CATEGORY_ORDER_STORAGE_KEY)
        except Exception as error:
            print(f"Error loading category order: {error}")
            stored = None
        return normalize_category_order(stored)

    def save_category_order(order):
        try:
            page.client_storage.set(
                CATEGORY_ORDER_STORAGE_KEY,
                normalize_category_order(order),
            )
        except Exception as error:
            print(f"Error saving category order: {error}")

    category_order = load_category_order()

    def load_quick_add_items():
        try:
            stored = page.client_storage.get(QUICK_ADD_STORAGE_KEY)
        except Exception as error:
            print(f"Error loading quick-add items: {error}")
            stored = None
        return normalize_quick_add_items(stored)

    def save_quick_add_items(items):
        try:
            page.client_storage.set(
                QUICK_ADD_STORAGE_KEY,
                [item.to_dict() for item in items],
            )
        except Exception as error:
            print(f"Error saving quick-add items: {error}")

    def load_bool_pref(key: str, default: bool = False) -> bool:
        try:
            stored = page.client_storage.get(key)
        except Exception as error:
            print(f"Error loading preference {key}: {error}")
            stored = None
        return parse_bool_pref(stored, default=default)

    def save_bool_pref(key: str, value: bool):
        try:
            page.client_storage.set(key, bool(value))
        except Exception as error:
            print(f"Error saving preference {key}: {error}")

    auto_sort_enabled = load_bool_pref(AUTO_SORT_STORAGE_KEY, False)
    auto_refresh_enabled = load_bool_pref(AUTO_REFRESH_STORAGE_KEY, False)
    last_sync_at = 0.0
    is_auto_refreshing = False
    is_editing_task = False

    quick_add_items = load_quick_add_items()
    current_tasks = []
    quick_add_row = ft.Row(
        scroll=ft.ScrollMode.AUTO,
        spacing=6,
        vertical_alignment=ft.CrossAxisAlignment.CENTER,
    )
    suggestions_row = ft.Row(
        scroll=ft.ScrollMode.AUTO,
        spacing=6,
        visible=False,
    )

    def get_custom_emojis():
        return build_custom_emoji_map(quick_add_items)

    def load_shopping_task_meta():
        nonlocal time
        time = None
        if not todoist_config.is_complete:
            title_text.current.value = "Einkaufsliste"
            return
        shopping_task = get_task(get_api(), todoist_config.shopping_task_id)
        if shopping_task:
            title_text.current.value = shopping_task.content
            if shopping_task.due and shopping_task.due.date:
                try:
                    datum_obj = shopping_task.due.date
                    time = datum_obj.strftime("%A")
                    print(time)
                except ValueError as ve:
                    print(f"Date parsing error: {ve}")
        else:
            title_text.current.value = "Einkaufsliste"

    def delete_task(task_id):
        client = get_api()
        if client is None:
            return
        try:
            client.delete_task(task_id)
        except Exception as error:
            print(f"Error deleting task: {error}")

    def increment_task_quantity(task):
        if not ensure_configured():
            return
        new_content = increment_item_quantity(task.content)
        if not new_content or new_content == task.content:
            return
        try:
            update_task_content(get_api(), task.id, new_content)
        except Exception as error:
            print(f"Error incrementing task quantity: {error}")
            page.open(ft.SnackBar(ft.Text(f"Fehler beim Erhöhen der Menge: {error}")))
            return
        task.content = new_content
        refresh_tasks(list(current_tasks))

    def open_edit_task_dialog(task):
        nonlocal is_editing_task
        if not ensure_configured():
            return

        def clear_error(_):
            if edit_field.error_text:
                edit_field.error_text = None
                page.update()

        def close_dialog(_=None):
            nonlocal is_editing_task
            is_editing_task = False
            page.close(dialog)

        def on_dialog_dismiss(_):
            nonlocal is_editing_task
            is_editing_task = False

        def save_edit(_):
            new_content = (edit_field.value or "").strip()
            if not new_content:
                edit_field.error_text = "Bitte einen Artikelnamen eingeben."
                page.update()
                return
            if new_content == task.content:
                close_dialog()
                return
            try:
                update_task_content(get_api(), task.id, new_content)
            except Exception as error:
                print(f"Error updating task content: {error}")
                page.open(ft.SnackBar(ft.Text(f"Fehler beim Umbenennen: {error}")))
                return
            task.content = new_content
            close_dialog()
            if auto_sort_enabled:
                sort_and_sync_tasks(
                    tasks=list(current_tasks),
                    silent=True,
                    enrich_emojis=False,
                )
            else:
                refresh_tasks(list(current_tasks))
            page.open(ft.SnackBar(ft.Text("Artikel aktualisiert.")))

        edit_field = ft.TextField(
            label="Artikel",
            value=task.content,
            autofocus=True,
            dense=True,
            on_submit=save_edit,
            on_change=clear_error,
        )
        dialog = ft.AlertDialog(
            modal=True,
            title=ft.Text("Artikel bearbeiten"),
            content=edit_field,
            on_dismiss=on_dialog_dismiss,
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Abbrechen", on_click=close_dialog),
                ft.ElevatedButton("Speichern", on_click=save_edit),
            ],
        )
        is_editing_task = True
        page.open(dialog)

    def focus_task_input():
        if task_input.current is not None:
            task_input.current.focus()

    def clear_suggestions():
        suggestions_row.controls.clear()
        suggestions_row.visible = False

    def rebuild_quick_add_bar():
        custom_emojis = get_custom_emojis()
        existing_normalized = {normalize_item_name(t.content) for t in current_tasks}
        quick_add_row.controls.clear()

        for item in quick_add_items:
            already_on_list = normalize_item_name(item.name) in existing_normalized
            label_text = chip_label(item, custom_emojis)
            full_text = format_item_for_list(item, custom_emojis)
            is_emoji_chip = item.emoji_only and has_emoji(label_text)
            quick_add_row.controls.append(
                ft.Chip(
                    label=ft.Text(label_text, size=18 if is_emoji_chip else 13),
                    leading=ft.Icon(ft.Icons.CHECK, size=14) if already_on_list else None,
                    opacity=0.55 if already_on_list else 1.0,
                    tooltip=(
                        f"{full_text} (schon auf der Liste)"
                        if already_on_list
                        else f"{full_text} hinzufügen"
                    ),
                    padding=ft.padding.symmetric(horizontal=6, vertical=2),
                    on_click=lambda _, fav=item: add_quick_item(fav),
                )
            )

        quick_add_row.controls.append(
            ft.IconButton(
                icon=ft.Icons.ADD,
                icon_size=20,
                tooltip="Favoriten verwalten",
                on_click=open_favorites_dialog,
            )
        )

    def refresh_tasks(tasks=None):
        nonlocal last_sync_at
        task_list.current.controls.clear()
        if not todoist_config.is_complete:
            current_tasks.clear()
            task_list.current.controls.append(
                ft.Container(
                    padding=20,
                    content=ft.Column(
                        controls=[
                            ft.Icon(
                                ft.Icons.SHOPPING_CART_OUTLINED,
                                size=42,
                                color=ft.Colors.GREY_500,
                            ),
                            ft.Text(
                                "Todoist ist noch nicht eingerichtet.",
                                size=16,
                                weight=ft.FontWeight.W_600,
                            ),
                            ft.Text(
                                "Hinterlege deinen Todoist API-Token und wähle deine Einkaufsliste aus.",
                                color=ft.Colors.GREY_600,
                                text_align=ft.TextAlign.CENTER,
                            ),
                            ft.ElevatedButton(
                                "Todoist jetzt einrichten",
                                icon=ft.Icons.LINK,
                                on_click=open_todoist_settings_dialog,
                            ),
                        ],
                        horizontal_alignment=ft.CrossAxisAlignment.CENTER,
                        spacing=10,
                    ),
                )
            )
            rebuild_quick_add_bar()
            page.update()
            return

        if tasks is None:
            tasks = get_tasks(get_api(), todoist_config.shopping_task_id)
            last_sync_at = monotonic()
        current_tasks[:] = tasks
        for task in tasks:
            category = categorize_item(task.content)
            task_row = ft.Row(
                controls=[
                    ft.Container(
                        content=ft.Text(task.content),
                        expand=True,
                        on_click=lambda e, t=task: open_edit_task_dialog(t),
                    ),
                    ft.Text(category.display, size=12, color=ft.Colors.GREY_600),
                    ft.IconButton(
                        icon=ft.Icons.ADD,
                        icon_size=18,
                        visual_density=ft.VisualDensity.COMPACT,
                        tooltip="Menge erhöhen",
                        on_click=lambda e, t=task: increment_task_quantity(t),
                    ),
                    ft.IconButton(
                        icon=ft.Icons.EDIT_OUTLINED,
                        icon_size=18,
                        visual_density=ft.VisualDensity.COMPACT,
                        tooltip="Artikel bearbeiten",
                        on_click=lambda e, t=task: open_edit_task_dialog(t),
                    ),
                    ft.IconButton(
                        icon=ft.Icons.DELETE_OUTLINE,
                        visual_density=ft.VisualDensity.COMPACT,
                        tooltip="Delete task",
                        on_click=lambda e, task_id=task.id: (
                            delete_task(task_id),
                            refresh_tasks()
                        )
                    )
                ],
                alignment=ft.MainAxisAlignment.START,
                vertical_alignment=ft.CrossAxisAlignment.CENTER,
                spacing=4,
            )
            task_list.current.controls.append(task_row)
        rebuild_quick_add_bar()
        page.update()

    def refresh_after_add():
        if auto_sort_enabled:
            sort_and_sync_tasks(tasks=None, silent=True, enrich_emojis=False)
        else:
            refresh_tasks()

    def add_quick_item(fav: QuickAddItem):
        if not ensure_configured():
            return
        existing_normalized = {normalize_item_name(t.content) for t in current_tasks}
        if normalize_item_name(fav.name) in existing_normalized:
            page.open(ft.SnackBar(ft.Text(f"{fav.name} steht schon auf der Liste.")))
            return

        text = format_item_for_list(fav, get_custom_emojis())
        add_task(get_api(), todoist_config.shopping_task_id, text)
        refresh_after_add()
        page.open(ft.SnackBar(ft.Text(f"{text} hinzugefügt.")))

    def select_suggestion(suggestion: str):
        if not ensure_configured():
            return
        add_task(get_api(), todoist_config.shopping_task_id, suggestion)
        task_input.current.value = ""
        clear_suggestions()
        refresh_after_add()
        focus_task_input()

    def on_input_change(e):
        query = task_input.current.value or ""
        suggestions = get_autocomplete_suggestions(
            query,
            quick_add_items,
            existing_task_contents=[t.content for t in current_tasks],
            custom_emojis=get_custom_emojis(),
        )
        suggestions_row.controls.clear()
        for suggestion in suggestions:
            suggestions_row.controls.append(
                ft.Chip(
                    label=ft.Text(suggestion, size=13),
                    padding=ft.padding.symmetric(horizontal=6, vertical=2),
                    on_click=lambda _, text=suggestion: select_suggestion(text),
                )
            )
        suggestions_row.visible = bool(suggestions)
        page.update()

    def add_item(e):
        raw_text = (task_input.current.value or "").strip()
        if raw_text:
            if not ensure_configured():
                return
            enriched_text = add_product_emoji(raw_text, custom_emojis=get_custom_emojis())
            add_task(get_api(), todoist_config.shopping_task_id, enriched_text)
            task_input.current.value = ""
            clear_suggestions()
            refresh_after_add()
        focus_task_input()

    def resync_tasks(e):
        nonlocal last_sync_at
        if not ensure_configured():
            return
        try:
            tasks = get_tasks(
                get_api(),
                todoist_config.shopping_task_id,
                raise_on_error=True,
            )
        except Exception as error:
            print(f"Error refreshing tasks: {error}")
            page.open(ft.SnackBar(ft.Text(f"Fehler beim Neu laden: {error}")))
            return

        last_sync_at = monotonic()
        refresh_tasks(tasks)
        load_shopping_task_meta()
        page.update()
        page.open(ft.SnackBar(ft.Text("Einkaufsliste aktualisiert.")))

    def auto_refresh_on_focus():
        nonlocal last_sync_at, is_auto_refreshing
        if not should_trigger_auto_refresh(
            enabled=auto_refresh_enabled,
            configured=todoist_config.is_complete,
            busy=is_deleting_completed or is_auto_refreshing,
            dialog_open=is_editing_task,
            now=monotonic(),
            last_sync_at=last_sync_at,
        ):
            return
        is_auto_refreshing = True
        try:
            tasks = get_tasks(
                get_api(),
                todoist_config.shopping_task_id,
                raise_on_error=True,
            )
            last_sync_at = monotonic()
            refresh_tasks(tasks)
            load_shopping_task_meta()
            page.update()
        except Exception as error:
            print(f"Error auto-refreshing tasks: {error}")
        finally:
            is_auto_refreshing = False

    def sort_and_sync_tasks(tasks=None, silent: bool = False, enrich_emojis: bool = True):
        nonlocal last_sync_at
        if tasks is None:
            try:
                tasks = get_tasks(
                    get_api(),
                    todoist_config.shopping_task_id,
                    raise_on_error=True,
                )
            except Exception as error:
                print(f"Error loading tasks for sorting: {error}")
                page.open(ft.SnackBar(ft.Text(f"Fehler beim Laden der Aufgaben: {error}")))
                return
            last_sync_at = monotonic()

        if not tasks:
            if not silent:
                page.open(ft.SnackBar(ft.Text("Keine Artikel zum Sortieren vorhanden.")))
            return

        ordered_tasks = sort_tasks(
            tasks,
            key=lambda t: t.content,
            category_order=category_order,
        )
        content_updates = {}
        if enrich_emojis:
            custom_emojis = get_custom_emojis()
            for task in ordered_tasks:
                enriched = add_product_emoji(task.content, custom_emojis=custom_emojis)
                if enriched != task.content:
                    content_updates[str(task.id)] = enriched

        try:
            reorder_tasks_in_todoist(
                ordered_tasks,
                content_updates=content_updates or None,
                api_token=todoist_config.api_token,
            )
        except Exception as error:
            print(f"Error reordering tasks: {error}")
            page.open(ft.SnackBar(ft.Text(f"Fehler beim Sortieren in Todoist: {error}")))
            refresh_tasks(tasks)
            return

        for task in ordered_tasks:
            task_id = str(task.id)
            if task_id in content_updates:
                task.content = content_updates[task_id]

        refresh_tasks(ordered_tasks)
        if not silent:
            if content_updates:
                msg = f"{len(ordered_tasks)} Artikel sortiert ({len(content_updates)} Emojis ergänzt)."
            else:
                msg = f"{len(ordered_tasks)} Artikel in Todoist sortiert."
            page.open(ft.SnackBar(ft.Text(msg)))

    def sort_items(e):
        if not ensure_configured():
            return
        sort_and_sync_tasks(tasks=None, silent=False, enrich_emojis=True)

    def open_category_order_dialog(e):
        working_order = list(category_order)
        rows_column = ft.Column(
            spacing=4,
            scroll=ft.ScrollMode.AUTO,
            height=380,
            width=340,
        )

        def rebuild_rows():
            rows_column.controls.clear()
            for idx, cat_id in enumerate(working_order):
                category = CATEGORIES[cat_id]
                rows_column.controls.append(
                    ft.Row(
                        controls=[
                            ft.Text(f"{idx + 1}.", width=26, color=ft.Colors.GREY_600),
                            ft.Text(category.display, expand=True),
                            ft.IconButton(
                                icon=ft.Icons.ARROW_UPWARD,
                                icon_size=18,
                                tooltip="Nach oben",
                                disabled=(idx == 0),
                                on_click=lambda _, i=idx: move_category(i, -1),
                            ),
                            ft.IconButton(
                                icon=ft.Icons.ARROW_DOWNWARD,
                                icon_size=18,
                                tooltip="Nach unten",
                                disabled=(idx == len(working_order) - 1),
                                on_click=lambda _, i=idx: move_category(i, 1),
                            ),
                        ],
                        alignment=ft.MainAxisAlignment.START,
                        vertical_alignment=ft.CrossAxisAlignment.CENTER,
                        spacing=4,
                    )
                )

        def move_category(index, delta):
            target = index + delta
            if 0 <= target < len(working_order):
                working_order[index], working_order[target] = (
                    working_order[target],
                    working_order[index],
                )
                rebuild_rows()
                page.update()

        def reset_order(_):
            working_order[:] = list(DEFAULT_CATEGORY_ORDER)
            rebuild_rows()
            page.update()

        def save_order(_):
            category_order[:] = working_order
            save_category_order(category_order)
            page.close(dialog)
            page.open(ft.SnackBar(ft.Text("Kategorien-Reihenfolge gespeichert.")))

        rebuild_rows()
        dialog = ft.AlertDialog(
            modal=True,
            title=ft.Text("Kategorien priorisieren"),
            content=rows_column,
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Standard", on_click=reset_order),
                ft.TextButton("Abbrechen", on_click=lambda _: page.close(dialog)),
                ft.ElevatedButton("Speichern", on_click=save_order),
            ],
        )
        page.open(dialog)

    def open_favorites_dialog(e):
        working_items = list(quick_add_items)
        editing_index = None

        name_field = ft.TextField(
            label="Produkt",
            hint_text="z. B. Joghurt",
            expand=True,
            dense=True,
        )
        emoji_field = ft.TextField(
            label="Emoji",
            hint_text="🥣",
            width=76,
            dense=True,
        )
        emoji_only_cb = ft.Checkbox(label="Nur Emoji in Leiste", value=False)
        rows_column = ft.Column(
            spacing=4,
            scroll=ft.ScrollMode.AUTO,
            height=260,
            width=360,
        )

        def reset_form():
            nonlocal editing_index
            editing_index = None
            name_field.value = ""
            emoji_field.value = ""
            emoji_only_cb.value = False
            form_submit_btn.text = "Hinzufügen"
            form_submit_btn.icon = ft.Icons.ADD
            cancel_edit_btn.visible = False

        def submit_form(_):
            nonlocal editing_index
            clean_name = (name_field.value or "").strip()
            if not clean_name:
                return
            clean_emoji = (emoji_field.value or "").strip()
            new_item = QuickAddItem(
                name=clean_name,
                emoji=clean_emoji,
                emoji_only=bool(emoji_only_cb.value),
            )
            norm_new = normalize_item_name(clean_name)

            if editing_index is not None and 0 <= editing_index < len(working_items):
                working_items[editing_index] = new_item
                working_items[:] = [
                    item
                    for i, item in enumerate(working_items)
                    if i == editing_index or normalize_item_name(item.name) != norm_new
                ]
            else:
                existing_idx = next(
                    (
                        i
                        for i, item in enumerate(working_items)
                        if normalize_item_name(item.name) == norm_new
                    ),
                    None,
                )
                if existing_idx is not None:
                    working_items[existing_idx] = new_item
                else:
                    working_items.append(new_item)

            reset_form()
            rebuild_rows()
            page.update()

        def cancel_edit(_):
            reset_form()
            page.update()

        form_submit_btn = ft.ElevatedButton(
            "Hinzufügen",
            icon=ft.Icons.ADD,
            on_click=submit_form,
        )
        cancel_edit_btn = ft.TextButton(
            "Abbrechen",
            visible=False,
            on_click=cancel_edit,
        )

        def start_edit(index):
            nonlocal editing_index
            item = working_items[index]
            editing_index = index
            name_field.value = item.name
            emoji_field.value = item.emoji
            emoji_only_cb.value = item.emoji_only
            form_submit_btn.text = "Übernehmen"
            form_submit_btn.icon = ft.Icons.CHECK
            cancel_edit_btn.visible = True
            page.update()

        def move_item(index, delta):
            target = index + delta
            if 0 <= target < len(working_items):
                working_items[index], working_items[target] = (
                    working_items[target],
                    working_items[index],
                )
                if editing_index == index:
                    start_edit(target)
                elif editing_index == target:
                    start_edit(index)
                rebuild_rows()
                page.update()

        def delete_item(index):
            nonlocal editing_index
            del working_items[index]
            if editing_index is not None:
                if editing_index == index:
                    reset_form()
                elif editing_index > index:
                    editing_index -= 1
            rebuild_rows()
            page.update()

        def rebuild_rows():
            preview_map = build_custom_emoji_map(working_items)
            rows_column.controls.clear()
            for idx, item in enumerate(working_items):
                preview = chip_label(item, preview_map)
                full = format_item_for_list(item, preview_map)
                display = f"{preview} → {full}" if preview != full else full
                rows_column.controls.append(
                    ft.Row(
                        controls=[
                            ft.Text(display, expand=True),
                            ft.IconButton(
                                icon=ft.Icons.ARROW_UPWARD,
                                icon_size=18,
                                tooltip="Nach oben",
                                disabled=(idx == 0),
                                on_click=lambda _, i=idx: move_item(i, -1),
                            ),
                            ft.IconButton(
                                icon=ft.Icons.ARROW_DOWNWARD,
                                icon_size=18,
                                tooltip="Nach unten",
                                disabled=(idx == len(working_items) - 1),
                                on_click=lambda _, i=idx: move_item(i, 1),
                            ),
                            ft.IconButton(
                                icon=ft.Icons.EDIT_OUTLINED,
                                icon_size=18,
                                tooltip="Bearbeiten",
                                on_click=lambda _, i=idx: start_edit(i),
                            ),
                            ft.IconButton(
                                icon=ft.Icons.DELETE_OUTLINE,
                                icon_size=18,
                                tooltip="Entfernen",
                                on_click=lambda _, i=idx: delete_item(i),
                            ),
                        ],
                        alignment=ft.MainAxisAlignment.START,
                        vertical_alignment=ft.CrossAxisAlignment.CENTER,
                        spacing=2,
                    )
                )

        def reset_favorites(_):
            working_items[:] = list(DEFAULT_QUICK_ADD_ITEMS)
            reset_form()
            rebuild_rows()
            page.update()

        def save_favorites(_):
            quick_add_items[:] = working_items
            save_quick_add_items(quick_add_items)
            rebuild_quick_add_bar()
            page.close(dialog)
            page.update()
            page.open(ft.SnackBar(ft.Text("Favoriten gespeichert.")))

        rebuild_rows()
        dialog_content = ft.Column(
            controls=[
                ft.Row(controls=[name_field, emoji_field], spacing=8),
                ft.Row(
                    controls=[emoji_only_cb, cancel_edit_btn, form_submit_btn],
                    alignment=ft.MainAxisAlignment.SPACE_BETWEEN,
                    vertical_alignment=ft.CrossAxisAlignment.CENTER,
                ),
                ft.Divider(height=8),
                rows_column,
            ],
            spacing=8,
            tight=True,
            width=360,
        )
        dialog = ft.AlertDialog(
            modal=True,
            title=ft.Text("Favoriten & Emojis"),
            content=dialog_content,
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Standard", on_click=reset_favorites),
                ft.TextButton("Abbrechen", on_click=lambda _: page.close(dialog)),
                ft.ElevatedButton("Speichern", on_click=save_favorites),
            ],
        )
        page.open(dialog)

    def open_todoist_settings_dialog(e=None):
        candidates = []
        selected_task_id = todoist_config.shopping_task_id

        token_field = ft.TextField(
            label="Todoist API-Token",
            value=todoist_config.api_token,
            password=True,
            can_reveal_password=True,
            helper_text="Todoist → Einstellungen → Integrationen → Entwickler",
            dense=True,
        )
        task_id_field = ft.TextField(
            label="Einkaufslisten-Aufgaben-ID",
            value=todoist_config.shopping_task_id,
            hint_text="Oben eine Aufgabe wählen oder ID direkt eingeben",
            dense=True,
        )
        filter_field = ft.TextField(
            label="Aufgaben filtern",
            hint_text="z. B. Einkauf",
            dense=True,
            visible=False,
        )
        status_text = ft.Text(
            "Gib deinen API-Token ein und lade deine Aufgaben, um die Einkaufsliste auszuwählen.",
            size=12,
            color=ft.Colors.GREY_600,
        )
        candidates_column = ft.Column(
            spacing=4,
            scroll=ft.ScrollMode.AUTO,
            height=220,
            width=380,
            visible=False,
        )

        def rebuild_candidate_rows():
            filtered = filter_candidates(candidates, filter_field.value or "")
            candidates_column.controls.clear()
            if not filtered:
                candidates_column.controls.append(
                    ft.Text("Keine passenden Aufgaben gefunden.", color=ft.Colors.GREY_600)
                )
                return

            for candidate in filtered:
                is_selected = candidate.task_id == selected_task_id
                subtitle_parts = []
                if candidate.project_name:
                    subtitle_parts.append(candidate.project_name)
                if candidate.subtask_count > 0:
                    subtitle_parts.append(f"{candidate.subtask_count} Unteraufgaben")
                subtitle = " • ".join(subtitle_parts)

                candidates_column.controls.append(
                    ft.Container(
                        border_radius=8,
                        bgcolor=(
                            ft.Colors.BLUE_50
                            if is_selected
                            else ft.Colors.with_opacity(0.03, ft.Colors.ON_SURFACE)
                        ),
                        border=ft.border.all(
                            1,
                            ft.Colors.BLUE_400 if is_selected else ft.Colors.TRANSPARENT,
                        ),
                        on_click=lambda _, c=candidate: select_candidate(c),
                        content=ft.ListTile(
                            dense=True,
                            leading=ft.Icon(
                                ft.Icons.RADIO_BUTTON_CHECKED
                                if is_selected
                                else ft.Icons.RADIO_BUTTON_UNCHECKED,
                                color=(
                                    ft.Colors.BLUE_600
                                    if is_selected
                                    else ft.Colors.GREY_500
                                ),
                                size=20,
                            ),
                            title=ft.Text(candidate.content, size=14),
                            subtitle=(
                                ft.Text(subtitle, size=12, color=ft.Colors.GREY_600)
                                if subtitle
                                else None
                            ),
                        ),
                    )
                )

        def select_candidate(candidate):
            nonlocal selected_task_id
            selected_task_id = candidate.task_id
            task_id_field.value = candidate.task_id
            status_text.value = f"Ausgewählt: {candidate.content}"
            status_text.color = ft.Colors.GREEN_700
            rebuild_candidate_rows()
            page.update()

        def on_filter_change(_):
            rebuild_candidate_rows()
            page.update()

        def on_task_id_change(_):
            nonlocal selected_task_id
            selected_task_id = (task_id_field.value or "").strip()
            if candidates:
                rebuild_candidate_rows()
                page.update()

        filter_field.on_change = on_filter_change
        task_id_field.on_change = on_task_id_change

        def load_candidates(_):
            token = (token_field.value or "").strip()
            if not token:
                status_text.value = "Bitte zuerst einen Todoist API-Token eingeben."
                status_text.color = ft.Colors.RED_600
                page.update()
                return

            load_btn.disabled = True
            status_text.value = "Lade Todoist-Aufgaben..."
            status_text.color = ft.Colors.GREY_600
            page.update()

            try:
                loaded = fetch_shopping_list_candidates(token)
            except Exception as error:
                status_text.value = f"Fehler beim Laden der Aufgaben: {error}"
                status_text.color = ft.Colors.RED_600
                candidates_column.visible = False
                filter_field.visible = False
            else:
                candidates[:] = loaded
                if loaded:
                    candidates_column.visible = True
                    filter_field.visible = True
                    status_text.value = (
                        f"{len(loaded)} Aufgaben geladen. Wähle deine Einkaufsliste:"
                    )
                    status_text.color = ft.Colors.GREEN_700
                    rebuild_candidate_rows()
                else:
                    candidates_column.visible = False
                    filter_field.visible = False
                    status_text.value = "Keine offenen Aufgaben in Todoist gefunden."
                    status_text.color = ft.Colors.ORANGE_700
            finally:
                load_btn.disabled = False
                page.update()

        load_btn = ft.ElevatedButton(
            "Aufgaben laden",
            icon=ft.Icons.DOWNLOAD,
            on_click=load_candidates,
        )

        def save_settings(_):
            nonlocal todoist_config, api_client, api_client_token
            clean_token = (token_field.value or "").strip()
            clean_task_id = (task_id_field.value or "").strip()
            if not clean_token:
                status_text.value = "Bitte einen gültigen API-Token eingeben."
                status_text.color = ft.Colors.RED_600
                page.update()
                return
            if not clean_task_id:
                status_text.value = (
                    "Bitte eine Einkaufslisten-Aufgabe auswählen oder eine Aufgaben-ID eingeben."
                )
                status_text.color = ft.Colors.RED_600
                page.update()
                return

            save_todoist_config(clean_token, clean_task_id)
            todoist_config = TodoistConfig(
                api_token=clean_token,
                shopping_task_id=clean_task_id,
            )
            api_client = None
            api_client_token = ""
            page.close(dialog)
            load_shopping_task_meta()
            refresh_tasks()
            page.open(ft.SnackBar(ft.Text("Todoist-Verbindung gespeichert.")))

        dialog = ft.AlertDialog(
            modal=True,
            title=ft.Text("Todoist-Verbindung"),
            content=ft.Column(
                controls=[
                    token_field,
                    ft.Row(
                        controls=[load_btn],
                        alignment=ft.MainAxisAlignment.START,
                    ),
                    status_text,
                    filter_field,
                    candidates_column,
                    task_id_field,
                ],
                spacing=8,
                tight=True,
                width=380,
            ),
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Abbrechen", on_click=lambda _: page.close(dialog)),
                ft.ElevatedButton("Speichern", on_click=save_settings),
            ],
        )
        page.open(dialog)

    def confirm_delete_completed(e):
        if is_deleting_completed:
            return
        if not ensure_configured():
            return

        def run_delete_completed(e):
            nonlocal is_deleting_completed
            page.close(confirm_dialog)
            is_deleting_completed = True

            progress_text = ft.Text("Suche erledigte Aufgaben...")
            progress_dialog = ft.AlertDialog(
                modal=True,
                title=ft.Text("Erledigte löschen"),
                content=ft.Row(
                    controls=[
                        ft.ProgressRing(width=24, height=24, stroke_width=3),
                        progress_text,
                    ],
                    spacing=16,
                    vertical_alignment=ft.CrossAxisAlignment.CENTER,
                ),
            )
            page.open(progress_dialog)
            page.update()

            def on_progress(deleted, total):
                progress_text.value = f"Lösche erledigte Aufgaben ({deleted}/{total})..."
                page.update()

            try:
                deleted_count = delete_completed_subtasks(
                    token=todoist_config.api_token,
                    parent_task_id=todoist_config.shopping_task_id,
                    on_progress=on_progress,
                )
            except Exception as error:
                print(f"Error deleting completed tasks: {error}")
                page.open(ft.SnackBar(ft.Text(f"Fehler beim Löschen erledigter Aufgaben: {error}")))
            else:
                refresh_tasks()
                if deleted_count == 0:
                    message = "Keine erledigten Aufgaben vorhanden."
                elif deleted_count == 1:
                    message = "1 erledigte Aufgabe endgültig gelöscht."
                else:
                    message = f"{deleted_count} erledigte Aufgaben endgültig gelöscht."
                page.open(ft.SnackBar(ft.Text(message)))
            finally:
                page.close(progress_dialog)
                is_deleting_completed = False
                page.update()

        confirm_dialog = ft.AlertDialog(
            modal=True,
            title=ft.Text("Erledigte endgültig löschen?"),
            content=ft.Text(
                "Alle abgeschlossenen Aufgaben der Einkaufsliste werden unwiderruflich aus Todoist gelöscht."
            ),
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Abbrechen", on_click=lambda _: page.close(confirm_dialog)),
                ft.ElevatedButton(
                    "Endgültig löschen",
                    bgcolor=ft.Colors.RED_600,
                    color=ft.Colors.WHITE,
                    on_click=run_delete_completed,
                ),
            ],
        )
        page.open(confirm_dialog)

    def show_about_dialog(e):
        about_dialog = ft.AlertDialog(
            title=ft.Text("Einkaufsliste"),
            content=ft.Column(
                controls=[
                    ft.Text(
                        format_version_label(APP_VERSION, APP_BUILD_NUMBER),
                        weight=ft.FontWeight.W_600,
                    ),
                    ft.Text(
                        "Inoffizielle Einkaufslisten-App für Todoist (nicht verbunden mit Doist).",
                        size=12,
                        color=ft.Colors.GREY_600,
                    ),
                    ft.Text(
                        GITHUB_REPO_URL,
                        size=12,
                        color=ft.Colors.BLUE_700,
                        selectable=True,
                    ),
                    ft.TextButton(
                        "GitHub-Projekt öffnen",
                        icon=ft.Icons.OPEN_IN_NEW,
                        on_click=lambda _: page.launch_url(GITHUB_REPO_URL),
                    ),
                ],
                tight=True,
                spacing=6,
            ),
            actions_alignment=ft.MainAxisAlignment.END,
            actions=[
                ft.TextButton("Schließen", on_click=lambda _: page.close(about_dialog)),
            ],
        )
        page.open(about_dialog)

    def checkbox_icon(enabled: bool):
        return ft.Icons.CHECK_BOX if enabled else ft.Icons.CHECK_BOX_OUTLINE_BLANK

    def toggle_auto_sort(e):
        nonlocal auto_sort_enabled
        auto_sort_enabled = not auto_sort_enabled
        save_bool_pref(AUTO_SORT_STORAGE_KEY, auto_sort_enabled)
        auto_sort_menu_item.icon = checkbox_icon(auto_sort_enabled)
        page.update()
        status = "aktiviert" if auto_sort_enabled else "deaktiviert"
        page.open(ft.SnackBar(ft.Text(f"Automatisch sortieren {status}.")))

    def toggle_auto_refresh(e):
        nonlocal auto_refresh_enabled
        auto_refresh_enabled = not auto_refresh_enabled
        save_bool_pref(AUTO_REFRESH_STORAGE_KEY, auto_refresh_enabled)
        auto_refresh_menu_item.icon = checkbox_icon(auto_refresh_enabled)
        page.update()
        status = "aktiviert" if auto_refresh_enabled else "deaktiviert"
        page.open(ft.SnackBar(ft.Text(f"Automatisch aktualisieren {status}.")))

    auto_sort_menu_item = ft.PopupMenuItem(
        text="Automatisch sortieren",
        icon=checkbox_icon(auto_sort_enabled),
        on_click=toggle_auto_sort,
    )
    auto_refresh_menu_item = ft.PopupMenuItem(
        text="Automatisch aktualisieren",
        icon=checkbox_icon(auto_refresh_enabled),
        on_click=toggle_auto_refresh,
    )

    page.appbar = ft.AppBar(
        title=ft.Text("Einkaufsliste", ref=title_text),
        actions=[
            ft.IconButton(
                icon=ft.Icons.REFRESH,
                tooltip="Neu laden",
                on_click=resync_tasks,
            ),
            ft.IconButton(
                icon=ft.Icons.SORT,
                tooltip="Nach Supermarkt sortieren",
                on_click=sort_items,
            ),
            ft.IconButton(
                ft.Icons.WB_SUNNY_OUTLINED,
                on_click=lambda e: page.open(ft.AlertDialog(title=ft.Text(time or "No due date")))
            ),
            ft.PopupMenuButton(
                icon=ft.CupertinoIcons.SETTINGS,
                tooltip="Einstellungen",
                menu_position=ft.PopupMenuPosition.UNDER,
                items=[
                    ft.PopupMenuItem(
                        text="Todoist-Verbindung",
                        icon=ft.Icons.LINK,
                        on_click=open_todoist_settings_dialog,
                    ),
                    ft.PopupMenuItem(
                        text="Sortieren",
                        icon=ft.Icons.SORT,
                        on_click=sort_items,
                    ),
                    ft.PopupMenuItem(
                        text="Favoriten verwalten",
                        icon=ft.Icons.STAR_OUTLINE,
                        on_click=open_favorites_dialog,
                    ),
                    ft.PopupMenuItem(
                        text="Kategorien priorisieren",
                        icon=ft.Icons.REORDER,
                        on_click=open_category_order_dialog,
                    ),
                    ft.PopupMenuItem(
                        text="Erledigte löschen",
                        icon=ft.Icons.DELETE_SWEEP_OUTLINED,
                        on_click=confirm_delete_completed,
                    ),
                    ft.PopupMenuItem(),
                    auto_sort_menu_item,
                    auto_refresh_menu_item,
                    ft.PopupMenuItem(),
                    ft.PopupMenuItem(
                        text=format_version_label(APP_VERSION),
                        icon=ft.Icons.INFO_OUTLINE,
                        on_click=show_about_dialog,
                    ),
                ],
            ),
        ],
        bgcolor=ft.Colors.with_opacity(0.04, ft.CupertinoColors.SYSTEM_BACKGROUND),
    )

    page.add(
        ft.Row(
            controls=[
                ft.TextField(
                    ref=task_input,
                    autofocus=True,
                    expand=True,
                    keyboard_type=ft.KeyboardType.TEXT,
                    on_change=on_input_change,
                    on_submit=add_item,
                ),
                ft.ElevatedButton(text="Add Item", on_click=add_item),
            ],
            spacing=8,
            vertical_alignment=ft.CrossAxisAlignment.CENTER,
        ),
        suggestions_row,
        quick_add_row,
        ft.ListView(ref=task_list, expand=True, spacing=10, padding=20, auto_scroll=True),
    )

    def on_lifecycle_change(e: ft.AppLifecycleStateChangeEvent):
        if e.state == ft.AppLifecycleState.RESUME:
            auto_refresh_on_focus()

    def on_window_event(e: ft.WindowEvent):
        if e.type == ft.WindowEventType.FOCUS:
            auto_refresh_on_focus()

    page.on_app_lifecycle_state_change = on_lifecycle_change
    page.window.on_event = on_window_event

    refresh_tasks()
    load_shopping_task_meta()
    page.update()
    if not todoist_config.is_complete:
        open_todoist_settings_dialog()


if __name__ == "__main__":
    ft.app(target=main)

