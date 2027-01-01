import unittest

from price_estimator import (
    calculate_shopping_total,
    estimate_item_price,
    normalize_price_key,
    parse_item_quantity,
)
from quick_add import DEFAULT_QUICK_ADD_ITEMS


class PriceEstimatorTests(unittest.TestCase):
    def test_parse_item_quantity_variants(self):
        cases = {
            "Milch": 1,
            "2x Milch 🥛": 2,
            "3x Vollkornbrot": 3,
            "4x Laugenbrezel 🥨": 4,
            "3× Apfel": 3,
            "4 mal Joghurt": 4,
            "3 Stück Gurke": 3,
            "2 Becher Quark": 2,
            "4 Dosen Kidneybohnen": 4,
            "3 Brezeln": 3,
            "4 Gurken": 4,
            "2x 500g Quark": 2,
            "500g Quark": 1,
            "1,5 kg Kartoffeln": 1,
            "5,0 Original Pils": 1,
            "🥚 3x Eier": 3,
            "Milch 2x 🥛": 2,
            "Milch (3x)": 3,
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(parse_item_quantity(raw), expected)

    def test_normalize_price_key(self):
        self.assertEqual(normalize_price_key("3x Milch 🥛"), "milch")
        self.assertEqual(normalize_price_key("Milch 2x 🥛"), "milch")
        self.assertEqual(normalize_price_key("2 Becher Quark"), "quark")

    def test_all_default_quick_add_items_have_prices(self):
        for item in DEFAULT_QUICK_ADD_ITEMS:
            with self.subTest(item=item.name):
                estimate = estimate_item_price(item.name)
                self.assertIsNotNone(estimate, f"Kein Preis für Standard-Favorit: {item.name}")
                self.assertGreater(estimate.unit_price, 0)
                self.assertEqual(estimate.quantity, 1)

    def test_compound_override_precedence(self):
        cases = [
            ("Passierte Tomaten", 0.65),
            ("Tomaten", 1.49),
            ("Kokosmilch", 1.55),
            ("Milch", 1.35),
            ("Süßkartoffeln", 0.89),
            ("Kartoffeln", 3.39),
            ("Gewürzgurken", 1.86),
            ("Gurke", 1.29),
            ("Saure Sahne", 0.59),
            ("Sahne", 0.79),
            ("Dinkelmehl", 1.25),
            ("Mehl", 0.85),
            ("Olivenöl", 4.99),
            ("Oliven", 1.65),
            ("Apfelsaft", 1.55),
            ("Äpfel", 2.99),
            ("Lauchzwiebeln", 0.69),
            ("Zwiebeln", 1.55),
            ("Hefeweizen", 1.29),
            ("Backhefe", 0.15),
            ("Kaffeebohnen", 11.99),
            ("Kidneybohnen", 0.89),
            ("Kräuterbaguette", 0.79),
            ("Baguette", 0.85),
            ("Franzbrötchen", 0.75),
            ("Brötchen", 0.39),
            ("Reisessig", 1.19),
            ("Reis", 1.95),
            ("Scheibenkäse", 2.45),
            ("Streukäse", 1.79),
            ("Frischkäse", 1.69),
            ("Leberkäse", 2.99),
        ]
        for name, expected_unit in cases:
            with self.subTest(name=name):
                estimate = estimate_item_price(name)
                self.assertIsNotNone(estimate)
                self.assertAlmostEqual(estimate.unit_price, expected_unit, places=2)

    def test_unknown_items_return_none(self):
        for name in ("Zahnpasta", "Toilettenpapier", "Spültabs"):
            with self.subTest(name=name):
                self.assertIsNone(estimate_item_price(name))

    def test_custom_price_override_and_quantities(self):
        estimate = estimate_item_price("3x Zahnpasta", custom_prices={"zahnpasta": 2.5})
        self.assertIsNotNone(estimate)
        self.assertEqual(estimate.source, "custom")
        self.assertEqual(estimate.quantity, 3)
        self.assertAlmostEqual(estimate.unit_price, 2.50, places=2)
        self.assertAlmostEqual(estimate.total_price, 7.50, places=2)

        milch = estimate_item_price("2x Milch 🥛", custom_prices={"Milch": 1.19})
        self.assertEqual(milch.source, "custom")
        self.assertAlmostEqual(milch.total_price, 2.38, places=2)

    def test_calculate_shopping_total(self):
        summary = calculate_shopping_total(
            [
                "2x Milch 🥛",       # 2 * 1.35 = 2.70
                "4x Laugenbrezel",   # 4 * 0.39 = 1.56
                "Zahnpasta",         # unpriced
                "3x Gurke",          # 3 * 1.29 = 3.87
            ]
        )
        self.assertAlmostEqual(summary["total"], 8.13, places=2)
        self.assertEqual(summary["priced_count"], 3)
        self.assertEqual(summary["unpriced_count"], 1)
        self.assertEqual(summary["total_count"], 4)
        self.assertEqual(summary["total_units"], 10)


if __name__ == "__main__":
    unittest.main()
