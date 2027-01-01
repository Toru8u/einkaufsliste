from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Iterable, Mapping

from categorizer import normalize_item_name
from emoji_enricher import strip_emojis


@dataclass(frozen=True)
class PriceRule:
    unit_price: float
    label: str
    substrings: tuple[str, ...] = ()
    word_patterns: tuple[str, ...] = ()


@dataclass(frozen=True)
class PriceEstimate:
    unit_price: float
    quantity: int
    total_price: float
    label: str
    source: str  # "custom" or "catalog"


# Tier 1: Specific compounds checked before general product rules to prevent
# collisions (e.g. "Passierte Tomaten" vs "Tomaten", "Kokosmilch" vs "Milch").
_PRICE_OVERRIDE_RULES: tuple[PriceRule, ...] = (
    PriceRule(
        0.65,
        "500 g Packung",
        substrings=(
            "passierte tomaten",
            "dosentomaten",
            "stückige tomaten",
            "gehackte tomaten",
        ),
    ),
    PriceRule(1.09, "Tube", substrings=("tomatenmark",)),
    PriceRule(
        1.86,
        "Glas",
        substrings=("gewürzgurke", "essiggurke", "saure gurke", "cornichon"),
    ),
    PriceRule(1.55, "400 ml Dose", substrings=("kokosmilch",)),
    PriceRule(2.39, "Packung", substrings=("milchschnitte",)),
    PriceRule(1.55, "500 g", substrings=("milchreis",)),
    PriceRule(0.89, "1 Stück", substrings=("süßkartoffel", "suesskartoffel")),
    PriceRule(1.89, "Becher", substrings=("kartoffelsalat",)),
    PriceRule(0.69, "Bund", substrings=("lauchzwiebel", "frühlingszwiebel")),
    PriceRule(0.59, "200 g Becher", substrings=("saure sahne",)),
    PriceRule(1.39, "Becher", substrings=("sour cream",)),
    PriceRule(0.79, "1 Stück", substrings=("kräuterbaguette",)),
    PriceRule(0.75, "1 Stück", substrings=("franzbrötchen",)),
    PriceRule(0.59, "1 Stück", substrings=("schokobrötchen",)),
    PriceRule(1.29, "Packung", substrings=("landbrötchen",)),
    PriceRule(1.49, "Packung", substrings=("knusperbrezel", "salzbrezel")),
    PriceRule(1.25, "1 kg", substrings=("dinkelmehl",)),
    PriceRule(2.39, "Packung", substrings=("semmelbrösel", "paniermehl")),
    PriceRule(0.49, "250 g", substrings=("puderzucker",)),
    PriceRule(4.99, "Flasche Bio", substrings=("olivenöl", "olivenoel")),
    PriceRule(2.49, "Flasche", substrings=("rapsöl", "rapsoel")),
    PriceRule(1.19, "Flasche", substrings=("reisessig",)),
    PriceRule(1.49, "Flasche", substrings=("balsamico",)),
    PriceRule(0.99, "Dose (ohne Pfand)", substrings=("apfelwein", "bembel")),
    PriceRule(1.55, "1 L Bio", substrings=("apfelsaft",)),
    PriceRule(1.49, "1 L (ohne Pfand)", substrings=("orangensaft", "o-saft")),
    PriceRule(1.99, "750 ml", substrings=("limettensaft",)),
    PriceRule(1.45, "Glas Bio", substrings=("apfelmark", "apfelmus")),
    PriceRule(11.99, "1 kg Bohnen", substrings=("kaffeebohne", "espressobohne")),
    PriceRule(
        1.29,
        "Flasche (ohne Pfand)",
        substrings=("hefeweizen", "weizenbier", "erdinger"),
    ),
    PriceRule(2.45, "Packung", substrings=("scheibenkäse", "gouda scheiben")),
    PriceRule(
        1.79,
        "Packung",
        substrings=("streukäse", "reibekäse", "geriebener käse"),
    ),
    PriceRule(1.69, "Becher", substrings=("frischkäse",)),
    PriceRule(1.59, "Packung", substrings=("hirtenkäse", "feta", "patros")),
    PriceRule(3.29, "Packung", substrings=("raclette",)),
    PriceRule(2.99, "Packung", substrings=("leberkäse", "fleischkäse")),
    PriceRule(5.49, "Stück", substrings=("bergkäse", "gruyère", "gruyere")),
    PriceRule(4.99, "Flasche", substrings=("sojasauce", "sojasoße", "sojasosse")),
    PriceRule(2.79, "Packung", substrings=("sojagranulat", "soja granulat")),
    PriceRule(3.29, "Packung", substrings=("backkakao", "back-kakao", "kakaopulver")),
    PriceRule(1.79, "200 g", substrings=("kuvertüre", "kuvertuere")),
    PriceRule(1.49, "ca. 125 g", substrings=("pfefferschinken", "pfeffer schinken")),
    PriceRule(
        0.89,
        "500 g Packung",
        substrings=("toastbrot", "vollkorntoast", "sandwichtoast"),
    ),
    PriceRule(2.49, "Packung", substrings=("knuspermüsli", "müsli", "muesli")),
    PriceRule(2.79, "Packung", substrings=("stremellachs",)),
    PriceRule(3.49, "Packung", substrings=("räucherlachs", "raeucherlachs")),
    PriceRule(
        2.79,
        "Packung",
        substrings=(
            "backofenfisch",
            "backofen fisch",
            "fischstäbchen",
            "fischstaebchen",
        ),
    ),
    PriceRule(4.49, "Packung", substrings=("fonduefleisch",)),
    PriceRule(
        2.49,
        "Packung",
        substrings=("veganes hack", "veg. hack", "hack veg", "tofu gehackt"),
    ),
    PriceRule(
        2.49,
        "Packung",
        substrings=(
            "veggie burger",
            "sensational burger",
            "gemüsebällchen",
            "falafel",
            "nuggetz",
        ),
    ),
    PriceRule(
        0.69,
        "1 Stück",
        substrings=("buttercroissant", "laugenbuttercrois", "croissant"),
    ),
    PriceRule(1.22, "Packung Bio", substrings=("sonnenblumenkern",)),
    PriceRule(1.24, "Glas Bio", substrings=("gemüsebrühe", "brühe", "bruehe")),
    PriceRule(1.39, "Glas", substrings=("bratenfond", "braten fond")),
    PriceRule(
        1.49,
        "Bund / Topf",
        substrings=("kräuter der provence", "kräutertopf", "petersilie"),
    ),
    PriceRule(0.79, "Bund", substrings=("schnittlauch", "koriander")),
    PriceRule(2.69, "Packung", substrings=("kinder riegel",)),
    PriceRule(2.69, "Packung", substrings=("duplo",)),
    PriceRule(1.99, "Packung", substrings=("knoppers",)),
    PriceRule(1.69, "600 g Packung", substrings=("spekulatius",)),
    PriceRule(2.29, "Packung", substrings=("schokowaffel",)),
    PriceRule(1.69, "Packung", substrings=("doppelkeks",)),
    PriceRule(1.99, "200 g Packung", substrings=("walnuss", "walnüsse", "walnuesse")),
    PriceRule(1.49, "Dose / Packung", substrings=("erdnuss", "erdnüsse", "erdnuesse")),
    PriceRule(2.06, "Packung", substrings=("studentenfutter",)),
    PriceRule(1.10, "ca. 750 g", substrings=("rotkohl",)),
    PriceRule(2.75, "1 Kopf Bio", substrings=("blumenkohl",)),
    PriceRule(0.79, "1 Stück", substrings=("kohlrabi",)),
    PriceRule(1.79, "Packung", substrings=("piccolini", "pizza")),
)


# Tier 2: General product rules (all prices in EUR, excluding Pfand).
_PRODUCT_PRICE_RULES: tuple[PriceRule, ...] = (
    # Kühlregal
    PriceRule(
        1.35,
        "1 L Bio-Milch",
        substrings=("milch", "frischmilch", "vollmilch", "h-milch", "esl-milch"),
    ),
    PriceRule(0.99, "250 g", substrings=("butter",)),
    PriceRule(
        3.89,
        "Packung Bio-Eier",
        substrings=("bio-eier", "bioeier", "hühnereier"),
        word_patterns=(r"\beier\b", r"\bei\b"),
    ),
    PriceRule(0.69, "500 g Becher", substrings=("quark", "speisequark", "magerquark")),
    PriceRule(1.09, "Becher", substrings=("joghurt", "naturjoghurt")),
    PriceRule(0.79, "200 g Becher", substrings=("schlagsahne", "sahne")),
    PriceRule(
        0.99,
        "Becher",
        substrings=("crème fraîche", "creme fraiche", "creme fraîche"),
    ),
    PriceRule(0.79, "Becher", substrings=("schmand",)),
    PriceRule(3.75, "500 g", substrings=("mascarpone",)),
    PriceRule(1.79, "Packung", substrings=("gouda",)),
    PriceRule(2.49, "Packung", substrings=("halloumi",)),
    PriceRule(0.89, "125 g", substrings=("mozzarella",)),
    PriceRule(4.49, "Stück", substrings=("parmesan", "parmigiano")),
    PriceRule(3.49, "Stück", substrings=("grana padano",)),
    PriceRule(1.39, "Becher Bio", substrings=("hummus",)),
    PriceRule(2.29, "Packung", substrings=("tofu",)),
    PriceRule(1.15, "Packung", substrings=("knöpfle", "spätzle", "spaetzle")),
    PriceRule(
        0.15,
        "Würfel",
        substrings=("backhefe", "frischhefe"),
        word_patterns=(r"\bhefe\b",),
    ),
    PriceRule(1.65, "Packung", substrings=("olive",)),
    PriceRule(2.45, "Packung", word_patterns=(r"\bkäse\b", r"\bkaese\b")),
    # Obst & Gemüse
    PriceRule(1.29, "1 Stück", substrings=("gurke",)),
    PriceRule(1.49, "Packung", substrings=("tomate", "cocktailtomate", "romatomate")),
    PriceRule(1.99, "1 kg Bio", substrings=("karotte", "möhre", "moehre")),
    PriceRule(1.95, "ca. 1 kg Bio", substrings=("banane",)),
    PriceRule(2.99, "Beutel", substrings=("apfel", "äpfel", "aepfel")),
    PriceRule(1.49, "ca. 450 g", substrings=("birne",)),
    PriceRule(5.49, "300 g", substrings=("heidelbeere", "blaubeere")),
    PriceRule(1.99, "125 g", substrings=("himbeere",)),
    PriceRule(1.55, "1 kg", substrings=("zwiebel",)),
    PriceRule(0.80, "1 Knolle", substrings=("knoblauch",)),
    PriceRule(3.39, "Beutel", substrings=("kartoffel",)),
    PriceRule(2.79, "500 g", substrings=("paprika",)),
    PriceRule(1.19, "500 g", substrings=("brokkoli", "broccoli")),
    PriceRule(2.29, "Packung", substrings=("champignon", "pilze")),
    PriceRule(0.89, "ca. 450 g", substrings=("zucchini",)),
    PriceRule(0.99, "150 g", substrings=("babyspinat", "spinat")),
    PriceRule(
        1.49,
        "Packung / Kopf",
        substrings=("salat", "pflücksalat", "feldsalat", "rucola"),
    ),
    PriceRule(0.79, "Bund / 200 g", substrings=("radieschen",)),
    PriceRule(1.99, "1 Knolle", substrings=("sellerie",)),
    PriceRule(2.29, "200 g Bio", substrings=("ingwer",)),
    PriceRule(1.99, "100 g", substrings=("peperoni", "chili")),
    # Brot & Backwaren
    PriceRule(
        0.39,
        "1 Stück",
        substrings=("brötchen", "broetchen", "krüstchen", "semmel"),
    ),
    PriceRule(0.39, "1 Stück", substrings=("brezel", "laugenbrezel")),
    PriceRule(0.39, "1 Stück", substrings=("laugenstange",)),
    PriceRule(0.85, "1 Stück", substrings=("baguette",)),
    PriceRule(
        1.39,
        "1 Laib",
        substrings=("krustenbrot", "wurzelbrot", "vollkornbrot", "mischbrot"),
        word_patterns=(r"\bbrot\b",),
    ),
    # Fleisch, Wurst & Fisch
    PriceRule(2.49, "ca. 165 g", substrings=("salami",)),
    PriceRule(1.49, "ca. 120 g", substrings=("schinken",)),
    PriceRule(3.69, "Packung", substrings=("wiener", "würstchen")),
    PriceRule(9.78, "XXL Packung", substrings=("gulasch",)),
    PriceRule(8.99, "Packung", substrings=("schnitzel",)),
    PriceRule(2.99, "Packung", substrings=("lachsforelle", "lachs")),
    # Vorrat & Konserven
    PriceRule(
        0.85,
        "500 g Bio",
        substrings=("spaghetti", "nudeln", "penne", "fusilli"),
        word_patterns=(r"\bpasta\b",),
    ),
    PriceRule(
        1.95,
        "500 g Bio",
        substrings=("naturreis", "basmatireis", "jasminreis", "vollkornreis"),
        word_patterns=(r"\breis\b",),
    ),
    PriceRule(1.05, "500 g Bio", substrings=("bulgur",)),
    PriceRule(1.05, "500 g Bio", substrings=("couscous",)),
    PriceRule(1.75, "Packung Bio", substrings=("quinoa",)),
    PriceRule(0.85, "500 g Bio", substrings=("haferflocken",)),
    PriceRule(1.45, "Packung / Dose", substrings=("linsen",)),
    PriceRule(0.89, "Dose", substrings=("kidneybohne", "bohnen")),
    PriceRule(0.59, "Dose", substrings=("kichererbse",)),
    PriceRule(
        1.25,
        "Dose",
        substrings=("goldmais", "dosenmais"),
        word_patterns=(r"\bmais\b",),
    ),
    PriceRule(1.25, "Dose", substrings=("erbsen",)),
    PriceRule(0.85, "1 kg Bio", substrings=("weizenmehl",), word_patterns=(r"\bmehl\b",)),
    PriceRule(0.99, "1 kg", word_patterns=(r"\bzucker\b",)),
    PriceRule(2.49, "Glas", substrings=("marmelade", "konfitüre", "konfituere")),
    PriceRule(1.59, "Glas", substrings=("pesto",)),
    PriceRule(0.99, "Tube / Glas", substrings=("senf",)),
    PriceRule(1.99, "Glas", substrings=("meerrettich",)),
    PriceRule(2.99, "Flasche", substrings=("sriracha",)),
    PriceRule(0.99, "Gewürz Bio", substrings=("curry",)),
    PriceRule(2.69, "Gewürz", substrings=("pfeffer",)),
    PriceRule(1.49, "Flasche", substrings=("essig",)),
    PriceRule(2.49, "Flasche", word_patterns=(r"\böl\b", r"\boel\b")),
    # Getränke (ohne Pfand)
    PriceRule(
        3.39,
        "1 Kasten (ohne Pfand)",
        substrings=("sprudel", "mineralwasser", "klosterquelle"),
        word_patterns=(r"\bwasser\b",),
    ),
    PriceRule(
        0.65,
        "Dose / Flasche (ohne Pfand)",
        substrings=("pils",),
        word_patterns=(r"\bbier\b",),
    ),
    PriceRule(2.99, "Flasche", substrings=("rotkäppchen", "freixenet", "sekt", "prosecco")),
    PriceRule(
        2.79,
        "Flasche",
        substrings=("rotwein", "weißwein", "weisswein", "merlot"),
        word_patterns=(r"\bwein\b",),
    ),
    # Snacks, Süßigkeiten & Kaffee
    PriceRule(11.99, "1 kg", substrings=("kaffee",)),
    PriceRule(0.99, "Tüte", substrings=("chips", "crunchips", "chipsfrisch")),
    PriceRule(0.99, "Packung", substrings=("salzstangen", "saltletts")),
    PriceRule(0.99, "Tafel", substrings=("schokolade", "ritter sport", "milka")),
    PriceRule(0.79, "Tüte", substrings=("gummibärchen", "goldbären", "haribo", "fruchtgummi")),
    PriceRule(1.69, "Packung", substrings=("keks", "kekse")),
)

_COMPILED_PRICE_OVERRIDES = tuple(
    (rule, tuple(re.compile(p, re.IGNORECASE) for p in rule.word_patterns))
    for rule in _PRICE_OVERRIDE_RULES
)
_COMPILED_PRODUCT_PRICES = tuple(
    (rule, tuple(re.compile(p, re.IGNORECASE) for p in rule.word_patterns))
    for rule in _PRODUCT_PRICE_RULES
)

_LEADING_MULTIPLIER_RE = re.compile(r"^(\d+)\s*[xX×]\s+")
_LEADING_UNIT_QTY_RE = re.compile(
    r"^(\d+)\s*(?:mal|st\.?|stück|stk\.?|pkg\.?|packung(?:en)?|pck\.?|becher|glas|gläser|dose(?:n)?|flasche(?:n)?|netz(?:e)?|bund|kasten|kästen|tafel(?:n)?|tüte(?:n)?|rolle(?:n)?|kugel(?:n)?|scheibe(?:n)?|knolle(?:n)?|kopf|köpfe|stange(?:n)?)\b",
    re.IGNORECASE,
)
_BARE_LEADING_QTY_RE = re.compile(
    r"^(\d+)\s+(?!(?:kg|g|mg|l|ml|cl|dl)\b|\d|%)",
    re.IGNORECASE,
)
_TRAILING_MULTIPLIER_RE = re.compile(r"\s+\(?(\d+)\s*[xX×]\)?$")


def _matches_rule(
    text: str,
    rule: PriceRule,
    patterns: tuple[re.Pattern[str], ...],
) -> bool:
    return any(sub in text for sub in rule.substrings) or any(
        pat.search(text) for pat in patterns
    )


def parse_item_quantity(text: str) -> int:
    """Parse planned item count from strings like '2x Milch', '3 Brezeln', or 'Milch 2x'."""
    cleaned = strip_emojis(text).strip()
    if not cleaned:
        return 1

    match = _LEADING_MULTIPLIER_RE.match(cleaned)
    if match:
        return max(int(match.group(1)), 1)

    match = _LEADING_UNIT_QTY_RE.match(cleaned)
    if match:
        return max(int(match.group(1)), 1)

    match = _BARE_LEADING_QTY_RE.match(cleaned)
    if match:
        count = int(match.group(1))
        if 1 <= count <= 99:
            return count

    match = _TRAILING_MULTIPLIER_RE.search(cleaned)
    if match:
        count = int(match.group(1))
        if 1 <= count <= 99:
            return count

    return 1


def normalize_price_key(name: str) -> str:
    """Normalize a shopping item name to a stable lookup key without quantities or emojis."""
    cleaned = strip_emojis(name).strip()
    cleaned = _TRAILING_MULTIPLIER_RE.sub("", cleaned).strip()
    return normalize_item_name(cleaned)


def _match_custom_price(
    normalized: str,
    raw_lower: str,
    custom_prices: Mapping[str, float] | None,
) -> float | None:
    if not custom_prices:
        return None

    cleaned_map: dict[str, float] = {}
    for key, value in custom_prices.items():
        clean_key = normalize_price_key(str(key))
        try:
            amount = float(value)
        except (TypeError, ValueError):
            continue
        if clean_key and amount > 0:
            cleaned_map[clean_key] = round(amount, 2)

    for candidate in (normalized, raw_lower):
        if candidate in cleaned_map:
            return cleaned_map[candidate]

    for key in sorted(cleaned_map, key=len, reverse=True):
        if len(key) >= 3 and key in normalized:
            return cleaned_map[key]

    return None


def estimate_item_price(
    name: str,
    custom_prices: Mapping[str, float] | None = None,
) -> PriceEstimate | None:
    """Estimate unit price, quantity, and total EUR price for a shopping item."""
    raw_no_emoji = strip_emojis(name).strip()
    if not raw_no_emoji:
        return None

    quantity = parse_item_quantity(name)
    raw_without_trailing = _TRAILING_MULTIPLIER_RE.sub("", raw_no_emoji).strip()
    raw_lower = raw_without_trailing.lower()
    lookup_norm = normalize_price_key(name)

    custom_price = _match_custom_price(lookup_norm, raw_lower, custom_prices)
    if custom_price is not None:
        return PriceEstimate(
            unit_price=custom_price,
            quantity=quantity,
            total_price=round(custom_price * quantity, 2),
            label="Eigener Preis",
            source="custom",
        )

    for candidate in (lookup_norm, raw_lower):
        for rule, patterns in _COMPILED_PRICE_OVERRIDES:
            if _matches_rule(candidate, rule, patterns):
                unit = round(rule.unit_price, 2)
                return PriceEstimate(
                    unit_price=unit,
                    quantity=quantity,
                    total_price=round(unit * quantity, 2),
                    label=rule.label,
                    source="catalog",
                )

    for candidate in (lookup_norm, raw_lower):
        for rule, patterns in _COMPILED_PRODUCT_PRICES:
            if _matches_rule(candidate, rule, patterns):
                unit = round(rule.unit_price, 2)
                return PriceEstimate(
                    unit_price=unit,
                    quantity=quantity,
                    total_price=round(unit * quantity, 2),
                    label=rule.label,
                    source="catalog",
                )

    return None


def calculate_shopping_total(
    items: Iterable[str],
    custom_prices: Mapping[str, float] | None = None,
) -> dict[str, Any]:
    """Calculate aggregate estimated EUR total and item/unit coverage for shopping items."""
    total = 0.0
    priced_count = 0
    unpriced_count = 0
    total_count = 0
    total_units = 0

    for item in items:
        total_count += 1
        qty = parse_item_quantity(item)
        total_units += qty
        estimate = estimate_item_price(item, custom_prices=custom_prices)
        if estimate is None:
            unpriced_count += 1
        else:
            priced_count += 1
            total += estimate.total_price

    return {
        "total": round(total, 2),
        "priced_count": priced_count,
        "unpriced_count": unpriced_count,
        "total_count": total_count,
        "total_units": total_units,
    }
