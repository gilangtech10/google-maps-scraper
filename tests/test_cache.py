from backend.services import TimedCache


def test_result_computed_before_a_clear_is_not_kept():
    cache = TimedCache()

    def build():
        cache.clear()      # a job finishes while the old numbers are being counted
        return "old"

    assert cache.get("total", build) == "old"
    assert cache.get("total", lambda: "new") == "new"
    assert cache.get("total", lambda: "unused") == "new"
