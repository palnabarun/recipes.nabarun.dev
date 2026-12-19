import hashlib
import html
import ipaddress
import json
import os
import re
import socket
from collections.abc import Iterator
from datetime import UTC, datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


def validate_url(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname or parts.username:
        raise ValueError("Expected a public HTTP or HTTPS recipe link")
    if parts.port not in (None, 80, 443):
        raise ValueError("Unexpected port")


def check_host(url: str) -> None:
    validate_url(url)
    for *_, address in socket.getaddrinfo(urlsplit(url).hostname, None):
        ip = ipaddress.ip_address(address[0])
        if not ip.is_global or ip.is_multicast:
            raise ValueError("Cannot fetch a non-public address")


class PublicRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_host(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download(url: str) -> str:
    check_host(url)
    request = Request(url, headers={"User-Agent": "NabarunRecipeBook/1.0"})
    with build_opener(PublicRedirects).open(request, timeout=15) as response:
        data = response.read(5_000_001)
        if len(data) > 5_000_000:
            raise ValueError("Recipe page exceeds 5 MB")
        return data.decode(response.headers.get_content_charset() or "utf-8", "replace")


class StructuredData(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_json = False
        self.blocks: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            mime = dict(attrs).get("type") or ""
            self.in_json = mime.lower().split(";")[0].strip() == "application/ld+json"

    def handle_data(self, data: str) -> None:
        if self.in_json:
            self.blocks.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "script":
            self.in_json = False


def as_list(value: Any) -> list:
    return value if isinstance(value, list) else [value]


def recipe_nodes(data: Any) -> Iterator[dict]:
    for node in as_list(data):
        if isinstance(node, dict):
            if any(
                str(t).split("/")[-1] == "Recipe" for t in as_list(node.get("@type"))
            ):
                yield node
            for child in node.values():
                yield from recipe_nodes(child)


def clean(text: str) -> str:
    return html.unescape(re.sub(r"<[^>]*>", "", text)).strip()


def lines(data: Any) -> Iterator[str]:
    for value in as_list(data):
        if isinstance(value, str):
            for line in re.split(r"\n|<br\s*/?>", value, flags=re.IGNORECASE):
                if text := clean(line):
                    yield text
        elif isinstance(value, dict):
            yield from lines(
                value.get("itemListElement") or value.get("text") or value.get("name")
            )


def minutes(duration: str | None) -> int:
    match = re.fullmatch(
        r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", duration or ""
    )
    if not match:
        return 0
    days, hours, mins, secs = (int(n or 0) for n in match.groups())
    return days * 1440 + hours * 60 + mins + (secs + 59) // 60


def parse_recipe(page: str, url: str) -> dict:
    parser = StructuredData()
    parser.feed(page)
    parser.close()
    for block in parser.blocks:
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        for node in recipe_nodes(data):
            title = clean(node.get("name") or "")
            ingredients = list(lines(node.get("recipeIngredient")))
            steps = list(lines(node.get("recipeInstructions")))
            if not (title and ingredients and steps):
                continue

            image = next(iter(as_list(node.get("image"))), "")
            if isinstance(image, dict):
                image = image.get("url") or image.get("contentUrl")
            photo = urljoin(url, image) if image else ""
            course = str(node.get("recipeCategory")).lower()
            categories = {
                "Breakfast": "breakfast|brunch",
                "Lunch": "lunch|salad",
                "Dessert": "dessert|cookie|cake",
                "Drinks": "drink|beverage",
                "Dinner": "dinner|main|supper",
            }
            category = next(
                (
                    name
                    for name, pattern in categories.items()
                    if re.search(pattern, course)
                ),
                "Other",
            )
            total = minutes(node.get("totalTime")) or minutes(
                node.get("prepTime")
            ) + minutes(node.get("cookTime"))
            return {
                "title": title,
                "category": category,
                "minutes": total,
                "servings": str(next(iter(as_list(node.get("recipeYield"))), "") or ""),
                "image": photo if photo.startswith("https://") else "",
                "ingredients": ingredients,
                "steps": steps,
            }
    raise ValueError(
        "No complete Recipe JSON-LD found. Use Bookmark: URL or enter the recipe manually."
    )


def from_link(url: str, bookmark: bool) -> dict:
    validate_url(url)
    if bookmark:
        parts = urlsplit(url)
        title = parts.path.strip("/").split("/")[-1].replace("-", " ").title()
        item = {"title": title or parts.hostname, "bookmark": True}
    else:
        item = parse_recipe(download(url), url)
    key = ("bookmark:" if bookmark else "recipe:") + url
    return {
        "id": hashlib.sha256(key.encode()).hexdigest()[:16],
        "date": datetime.now(UTC).isoformat(),
        "source": url,
        **item,
    }


def validate(item: dict) -> None:
    for key in ("id", "date", "title"):
        if not isinstance(item.get(key), str) or not item[key].strip():
            raise ValueError(f"Missing {key}")
    if item.get("source") or item.get("bookmark"):
        validate_url(item["source"])
    if not item.get("bookmark"):
        for key in ("ingredients", "steps"):
            values = item.get(key)
            if (
                not isinstance(values, list)
                or not values
                or not all(isinstance(v, str) and v.strip() for v in values)
            ):
                raise ValueError(f"Invalid {key}")


def import_requests(body: str, directory: Path = Path(".")) -> None:
    book = directory / "recipes.json"
    items = json.loads(book.read_text())
    requests = sorted((directory / "imports").glob("*"))
    links = []
    if not requests:
        match = re.search(
            r"(?im)^[ \t]*(?:(recipe|bookmark):[ \t]*)?(https?://\S+)[ \t]*\r?$", body
        )
        if match:
            links.append((match[2], (match[1] or "").lower() == "bookmark"))
    for path in requests:
        if path.is_symlink() or path.stat().st_size > 100_000:
            raise ValueError("Expected a small recipe file")
        if path.suffix == ".json":
            items.append(json.loads(path.read_text()))
        elif path.suffix == ".txt":
            text = path.read_text().strip()
            bookmark = text.lower().startswith("bookmark:")
            links.append(
                (text.partition(":")[2].strip() if bookmark else text, bookmark)
            )
        else:
            raise ValueError("Use imports/*.txt for URLs or imports/*.json for recipes")
    for url, bookmark in links:
        if not any(
            item.get("source") == url and bool(item.get("bookmark")) == bookmark
            for item in items
        ):
            items.append(from_link(url, bookmark))
    for item in items:
        validate(item)
    if len({item["id"] for item in items}) != len(items):
        raise ValueError("Duplicate recipe ID")
    if requests or links:
        book.write_text(json.dumps(items, indent=2, ensure_ascii=False) + "\n")
        for path in requests:
            path.unlink()


if __name__ == "__main__":
    import_requests(os.getenv("PR_BODY", ""))
