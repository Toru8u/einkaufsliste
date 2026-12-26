import unittest

from main import AUTO_REFRESH_COOLDOWN_SECONDS, parse_bool_pref, should_trigger_auto_refresh


class AutoActionHelpersTests(unittest.TestCase):
    def test_parse_bool_pref(self):
        self.assertTrue(parse_bool_pref(True))
        self.assertFalse(parse_bool_pref(False))
        self.assertTrue(parse_bool_pref("true"))
        self.assertTrue(parse_bool_pref("TRUE"))
        self.assertTrue(parse_bool_pref("1"))
        self.assertTrue(parse_bool_pref("yes"))
        self.assertTrue(parse_bool_pref("on"))
        self.assertFalse(parse_bool_pref("false"))
        self.assertFalse(parse_bool_pref("0"))
        self.assertFalse(parse_bool_pref("no"))
        self.assertFalse(parse_bool_pref("off"))
        self.assertTrue(parse_bool_pref(1))
        self.assertFalse(parse_bool_pref(0))
        self.assertFalse(parse_bool_pref(None))
        self.assertTrue(parse_bool_pref(None, default=True))
        self.assertFalse(parse_bool_pref("invalid"))
        self.assertTrue(parse_bool_pref("invalid", default=True))

    def test_should_trigger_auto_refresh_guards(self):
        base = dict(
            enabled=True,
            configured=True,
            busy=False,
            dialog_open=False,
            now=100.0,
            last_sync_at=90.0,
        )
        self.assertTrue(should_trigger_auto_refresh(**base))
        self.assertFalse(should_trigger_auto_refresh(**{**base, "enabled": False}))
        self.assertFalse(should_trigger_auto_refresh(**{**base, "configured": False}))
        self.assertFalse(should_trigger_auto_refresh(**{**base, "busy": True}))
        self.assertFalse(should_trigger_auto_refresh(**{**base, "dialog_open": True}))

    def test_should_trigger_auto_refresh_cooldown_and_dedup(self):
        # Within cooldown (e.g. simultaneous desktop RESUME + FOCUS)
        self.assertFalse(
            should_trigger_auto_refresh(
                enabled=True,
                configured=True,
                busy=False,
                dialog_open=False,
                now=100.5,
                last_sync_at=100.0,
            )
        )
        # Exactly at cooldown boundary
        self.assertTrue(
            should_trigger_auto_refresh(
                enabled=True,
                configured=True,
                busy=False,
                dialog_open=False,
                now=100.0 + AUTO_REFRESH_COOLDOWN_SECONDS,
                last_sync_at=100.0,
            )
        )
        # First sync (last_sync_at = 0.0)
        self.assertTrue(
            should_trigger_auto_refresh(
                enabled=True,
                configured=True,
                busy=False,
                dialog_open=False,
                now=10.0,
                last_sync_at=0.0,
            )
        )


if __name__ == "__main__":
    unittest.main()
