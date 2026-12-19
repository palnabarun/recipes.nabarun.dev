import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from import_recipes import check_host, import_requests, parse_recipe


class RecipeTests(unittest.TestCase):
    def test_graph_and_nested_sections(self) -> None:
        page = """
        <script type="application/ld+json">malformed</script>
        <script type="application/ld+json">
        [{"@graph":[{"@type":"Article"}, {
            "@type":["Recipe","HowTo"],"name":"Peas &amp; rice",
            "prepTime":"PT15M","cookTime":"PT1H",
            "recipeYield":["4","4 cups"],"recipeCategory":["Main course"],
            "image":[{"url":"/rice.jpg"}],
            "recipeIngredient":["1 cup rice","100 g peas"],
            "recipeInstructions":[
                {"@type":"HowToSection","itemListElement":[
                    {"@type":"HowToStep","text":"Rinse the <b>rice</b>."},
                    {"text":"Add peas."}
                ]},
                "Cook.<br>Serve."
            ]
        }]}]
        </script>
        """
        item = parse_recipe(page, "https://example.org/dishes/rice")
        self.assertEqual(item["title"], "Peas & rice")
        self.assertEqual(item["minutes"], 75)
        self.assertEqual(item["category"], "Dinner")
        self.assertEqual(item["servings"], "4")
        self.assertEqual(item["image"], "https://example.org/rice.jpg")
        self.assertEqual(
            item["steps"], ["Rinse the rice.", "Add peas.", "Cook.", "Serve."]
        )

    def test_missing_steps(self) -> None:
        with self.assertRaisesRegex(ValueError, "No complete Recipe"):
            parse_recipe(
                '<script type="application/ld+json">{"@type":"Recipe","name":"Pie","recipeIngredient":["flour"]}</script>',
                "https://example.org/pie",
            )

    def test_reject_private_targets(self) -> None:
        for url in ["file:///etc/passwd", "http://127.0.0.1/", "https://[::1]/"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                check_host(url)

    def test_bookmark_never_downloads_and_is_idempotent(self) -> None:
        with TemporaryDirectory() as folder:
            root = Path(folder)
            book = root / "recipes.json"
            book.write_text("[]")
            body = "Try next month\r\nBookmark: https://example.invalid/lemon-pie\r\n"
            import_requests(body, root)
            import_requests(body, root)
            (item,) = json.loads(book.read_text())
            self.assertTrue(item["bookmark"])
            self.assertEqual(item["title"], "Lemon Pie")
            self.assertNotIn("ingredients", item)

    def test_import_files_consumed_only_after_validation(self) -> None:
        with TemporaryDirectory() as folder:
            root = Path(folder)
            book = root / "recipes.json"
            book.write_text("[]")
            inbox = root / "imports"
            inbox.mkdir()
            link = inbox / "tea.txt"
            link.write_text("Bookmark: https://example.invalid/tea")
            recipe = inbox / "coffee.json"
            item = {
                "title": "Coffee",
                "date": "2026-01-01",
                "id": "coffee",
                "ingredients": ["Coffee beans"],
            }
            recipe.write_text(json.dumps(item))
            with self.assertRaises(ValueError):
                import_requests("", root)
            self.assertEqual(book.read_text(), "[]")
            self.assertTrue(link.exists())
            item["steps"] = ["Grind and brew."]
            recipe.write_text(json.dumps(item))
            import_requests("", root)
            self.assertEqual(len(json.loads(book.read_text())), 2)
            self.assertEqual(list(inbox.iterdir()), [])
