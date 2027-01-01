from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from app_version import APP_BUILD_NUMBER, APP_VERSION, GITHUB_REPO_URL
from categorizer import (
    CATEGORIES,
    DEFAULT_CATEGORY_ORDER,
    _CATEGORY_RULES,
    _OVERRIDE_RULES,
)
from emoji_enricher import _EMOJI_OVERRIDE_RULES, _PRODUCT_EMOJI_RULES
from price_estimator import _PRICE_OVERRIDE_RULES, _PRODUCT_PRICE_RULES
from quick_add import COMMON_AUTOCOMPLETE_PRODUCTS, DEFAULT_QUICK_ADD_ITEMS


def build_catalog() -> dict[str, Any]:
    """Export app metadata, category rules, emoji rules, and quick-add defaults."""
    return {
        "version": APP_VERSION,
        "build_number": APP_BUILD_NUMBER,
        "github_repo_url": GITHUB_REPO_URL,
        "categories": {
            cat_id: {
                "id": cat.id,
                "label": cat.label,
                "emoji": cat.emoji,
                "rank": cat.rank,
            }
            for cat_id, cat in CATEGORIES.items()
        },
        "default_category_order": list(DEFAULT_CATEGORY_ORDER),
        "category_override_rules": [
            {
                "category_id": rule.category_id,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _OVERRIDE_RULES
        ],
        "category_rules": [
            {
                "category_id": rule.category_id,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _CATEGORY_RULES
        ],
        "emoji_override_rules": [
            {
                "emoji": rule.emoji,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _EMOJI_OVERRIDE_RULES
        ],
        "product_emoji_rules": [
            {
                "emoji": rule.emoji,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _PRODUCT_EMOJI_RULES
        ],
        "price_override_rules": [
            {
                "unit_price": rule.unit_price,
                "label": rule.label,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _PRICE_OVERRIDE_RULES
        ],
        "product_price_rules": [
            {
                "unit_price": rule.unit_price,
                "label": rule.label,
                "substrings": list(rule.substrings),
                "word_patterns": list(rule.word_patterns),
            }
            for rule in _PRODUCT_PRICE_RULES
        ],
        "default_quick_add_items": [
            item.to_dict() for item in DEFAULT_QUICK_ADD_ITEMS
        ],
        "common_autocomplete_products": list(COMMON_AUTOCOMPLETE_PRODUCTS),
    }


def write_catalog(output_path: Path | None = None) -> Path:
    """Write the serialized web catalog JSON to disk."""
    target = output_path or (Path(__file__).resolve().parent / "catalog.json")
    target.write_text(
        json.dumps(build_catalog(), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return target


if __name__ == "__main__":
    written = write_catalog()
    print(f"Wrote {written}")
