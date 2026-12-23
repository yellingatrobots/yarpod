// Just enough of an element for the galleries: children that can be placed,
// taken out and replaced, and a record of every text of markup written.
export class StandInNode {
  readonly dataset: Record<string, string> = {};
  className = "";
  textContent = "";
  children: StandInNode[] = [];
  parent: StandInNode | null = null;
  /** Every piece of markup written to this element or in its place. */
  readonly writes: string[] = [];
  #html = "";

  get innerHTML(): string {
    return this.#html;
  }
  /** One child for each top-level element of the markup, whose tags this counts, nesting included. */
  set innerHTML(html: string) {
    this.#html = html;
    this.writes.push(html);
    this.children = topLevel(html).map((outer) => this.#child(outer));
  }
  set outerHTML(html: string) {
    const siblings = this.parent!.children;
    siblings[siblings.indexOf(this)] = this.parent!.#child(html);
  }
  get lastElementChild(): StandInNode | undefined {
    return this.children.at(-1);
  }
  #child(outer: string): StandInNode {
    const node = new StandInNode();
    node.#html = outer;
    node.parent = this;
    return node;
  }
  replaceChildren(): void {
    this.children = [];
  }
  insertBefore(node: StandInNode, before: StandInNode | null): void {
    node.remove();
    node.parent = this;
    this.children.splice(
      before === null ? this.children.length : this.children.indexOf(before),
      0,
      node,
    );
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): StandInNode[] {
    return [];
  }
  setAttribute(): void {}
  removeAttribute(): void {}
}

function topLevel(html: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (const tag of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*>/g)) {
    if (tag[2] === "img" || tag[2] === "input") continue;
    if (tag[1] === "") {
      if (depth === 0) start = tag.index;
      depth += 1;
    } else {
      depth -= 1;
      if (depth === 0) parts.push(html.slice(start, tag.index + tag[0].length));
    }
  }
  return parts;
}
