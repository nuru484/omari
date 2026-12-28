/*
 * What runs on a shop's QR page: finding things as they are typed, and
 * adding up what is picked. Plain JavaScript, sent inside the page, since
 * these pages load nothing else: about 4 KB. Without it the page still takes
 * an amount. Names go in as text and never as markup.
 *
 * What is picked is kept for this tab, so going on to pay and coming back
 * loses nothing. The server prices it all again: these sums are only shown.
 */
function shop() {
  /** The page is written with every one of these in it. */
  const at = (id: string) =>
    document.querySelector<HTMLElement>(`#${id}`) ?? document.body;
  const root = at("shop");
  const token = root.dataset.token ?? "";
  const most = Number(root.dataset.most);
  const maxLines = Number(root.dataset.lines);
  const box = at("find") as HTMLInputElement;
  const [list, title, said, picked, bar, pay] = [
    at("list"),
    at("title"),
    at("said"),
    at("picked"),
    at("bar"),
    at("pay") as HTMLButtonElement,
  ];
  interface Item {
    imageUrl: null | string;
    name: string;
    price: string;
    unit: string;
    unitId: string;
  }
  type Picked = Pick<Item, "name" | "price" | "unit" | "unitId"> & {
    count: number;
  };
  const key = `shop:${token}`;
  let basket: Picked[] = [];
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) ?? "null") as null | {
      at: number;
      basket: Picked[];
    };
    // Half an hour on, it is another visit. And one with a thing the shop no
    // longer sells can never be paid, so it is picked afresh.
    if (kept && Date.now() - kept.at < 1_800_000 && !root.dataset.afresh)
      basket = kept.basket;
  } catch {
    // Nothing kept, or nowhere to keep it.
  }
  let items: Item[] = [];
  const money = (pesewas: number) =>
    `GHS ${(pesewas / 100).toLocaleString("en-GH", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    })}`;
  const make = (tag: string, className = "", text = "") => {
    const made = document.createElement(tag);
    if (className) made.className = className;
    if (text) made.textContent = text;
    return made;
  };
  /** A piece needs no saying; a carton does. */
  const kind = (item: { unit: string }) =>
    item.unit === "piece" ? "" : `, ${item.unit}`;
  const countOf = (id: string) =>
    basket.find((one) => one.unitId === id)?.count ?? 0;

  function set(item: Omit<Picked, "count">, count: number) {
    const held = basket.find((one) => one.unitId === item.unitId);
    if (count <= 0) basket = basket.filter((one) => one !== held);
    else if (held) held.count = Math.min(count, 999);
    else if (basket.length < maxLines)
      basket.push({
        count,
        name: item.name,
        price: item.price,
        unit: item.unit,
        unitId: item.unitId,
      });
    try {
      sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), basket }));
    } catch {
      // It lasts as long as the page does.
    }
    draw();
  }
  /** Fewer, how many, more. */
  function steps(item: Omit<Picked, "count">, count: number) {
    const made = make("span", "steps");
    for (const [sign, by, word] of [
      ["−", -1, "One fewer"],
      ["+", 1, "One more"],
    ] as const) {
      const press = make("button", "", sign) as HTMLButtonElement;
      press.type = "button";
      press.dataset.key = `${word} ${item.unitId}`;
      press.setAttribute("aria-label", `${word}, ${item.name}`);
      press.onclick = () => {
        set(item, count + by);
      };
      made.append(press);
      if (by < 0) made.append(make("b", "", String(count)));
    }
    return made;
  }
  /** Its name, cut after three lines and whole to whoever asks, and what it costs. */
  function words(item: { name: string; unit: string }, pesewas: number) {
    const made = make("span");
    const name = make("span", "name", item.name + kind(item));
    // Two long names may differ only at their end: a tap shows it whole.
    name.title = item.name;
    name.onclick = () => name.classList.toggle("whole");
    made.append(name, make("small", "", money(pesewas)));
    return made;
  }
  /** A line of the list. A long name has it to itself, with the buttons under. */
  const lineFor = (item: { name: string }) =>
    make("li", item.name.length > 32 ? "item long" : "item");
  function row(item: Item) {
    const line = lineFor(item);
    if (item.imageUrl) {
      const picture = make("img") as HTMLImageElement;
      picture.loading = "lazy";
      picture.alt = "";
      picture.src = `/api/v1${item.imageUrl}`;
      line.append(picture);
    } else
      line.append(
        make("i", "", (Array.from(item.name)[0] ?? "").toUpperCase()),
      );
    line.append(words(item, Number(item.price)));
    const count = countOf(item.unitId);
    if (count > 0) line.append(steps(item, count));
    else {
      const add = make("button", "add", "Add") as HTMLButtonElement;
      add.type = "button";
      add.dataset.key = `One more ${item.unitId}`;
      add.setAttribute("aria-label", `Add ${item.name}${kind(item)}`);
      add.onclick = () => {
        set(item, 1);
      };
      line.append(add);
    }
    return line;
  }
  function draw() {
    // The same button is under the finger, or the keyboard, once redrawn.
    const held = (document.activeElement as HTMLElement | null)?.dataset.key;
    list.replaceChildren(...items.map(row));
    const total = basket.reduce(
      (sum, one) => sum + Number(one.price) * one.count,
      0,
    );
    picked.replaceChildren(
      ...basket.map((one) => {
        const line = lineFor(one);
        line.append(
          words(one, Number(one.price) * one.count),
          steps(one, one.count),
        );
        const hidden = make("input") as HTMLInputElement;
        hidden.type = "hidden";
        hidden.name = "i";
        hidden.value = `${one.unitId}:${String(one.count)}`;
        line.append(hidden);
        return line;
      }),
    );
    bar.hidden = basket.length === 0;
    const things = basket.reduce((sum, one) => sum + one.count, 0);
    at("things").textContent =
      `What you picked: ${String(things)} ${things === 1 ? "thing" : "things"}`;
    const over = total > most;
    pay.disabled = over;
    pay.textContent = over
      ? `The most in one payment is ${money(most)}`
      : `Pay ${money(total)}`;
    if (held)
      for (const one of document.querySelectorAll<HTMLElement>("[data-key]"))
        if (one.dataset.key === held) {
          one.focus();
          break;
        }
  }

  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function find() {
    const typed = box.value.trim();
    const mine = ++asked;
    root.setAttribute("aria-busy", "true");
    try {
      const answer = await fetch(
        `/api/v1/shop/${token}/items${typed ? `?search=${encodeURIComponent(typed)}` : ""}`,
      );
      if (!answer.ok) throw new Error(String(answer.status));
      const found = (await answer.json()) as { items: Item[]; recent: boolean };
      // An answer to what was typed before this one.
      if (mine !== asked) return;
      items = found.items;
      title.textContent = typed
        ? "What we found"
        : found.recent
          ? "Bought here lately"
          : "What the shop sells";
      said.textContent =
        typed && items.length === 0
          ? `Nothing here is called "${typed}". Try another word, or enter the amount below.`
          : typed
            ? `${String(items.length)} found`
            : "";
    } catch {
      if (mine !== asked) return;
      said.textContent =
        "We could not look just now. Check your connection, or enter the amount below.";
    }
    root.removeAttribute("aria-busy");
    draw();
  }
  box.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void find(), 180);
  };
  box.form?.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(timer);
    void find();
  });
  root.hidden = false;
  draw();
  void find();
}

/** The script as it is sent: this function's own text, called at once. */
export const SHOP_SCRIPT = `(${shop.toString()})()`;
