// Order-sensitive compare of two lists of { code, weight, count }.
export function sameStones(a, b) {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every(
      (stone, i) =>
        stone.code === right[i].code &&
        stone.weight === right[i].weight &&
        stone.count === right[i].count,
    )
  );
}

// One line for the Overview: what stones a product carries across its
// variants. `setups` are the saved setups; variants without one have none.
export function productStoneSummary(variantCount, setups) {
  const withStones = setups.filter((setup) => setup.stones?.length);
  if (!withStones.length) return { text: "No stones", stones: [] };
  const first = withStones[0].stones;
  if (
    withStones.length === variantCount &&
    withStones.every((setup) => sameStones(setup.stones, first))
  ) {
    const rows = first
      .map((s) => `${s.code} · ${s.weight} ct ×${s.count}`)
      .join(", ");
    return {
      text: `${rows} on all ${variantCount} variants`,
      stones: first,
    };
  }
  return { text: "Mixed", stones: [] };
}

// How a stone is named in pickers: its name and its ID, so it can be found
// by either. "Round G VS1 (RD-G-VS1)", or just the ID when it has no name.
export function stoneLabel(stone) {
  return stone.title && stone.title !== stone.code
    ? `${stone.title} (${stone.code})`
    : stone.code;
}
