import { RENEWAL_CARDS } from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import {
  normalizeRenewalLines,
  RENEWAL_OFFERS,
  MOCHI_FLAVOURS,
  type MochiCounts,
  priceRenewalOrder,
  type RenewalSelection,
} from "../../appwrite-functions/reservation-api/src/au-renewal.js";
export const RENEWAL_CART_KEY = "verygood-au-renewal-cart-v1";
function identity(line: RenewalSelection) {
  // Old local snapshots can omit defaults and use a different key order
  // from the submitted lines. Never match by line ID or price alone.
  return JSON.stringify([
    line.offerId, line.size, line.finish ?? "basic",
    line.chocolateType ?? (isRetiredCake(line) && line.offerId === "pave-cake" ? "dark" : undefined),
    line.almondPackaging, line.individualPackaging ?? false, line.mode,
    line.flavourCounts, line.chocolateIcingCount, line.parentLineId,
  ]);
}
export function addRenewalLines(
  current: readonly RenewalSelection[],
  incoming: RenewalSelection[],
): RenewalSelection[] {
  const merged = mergeRenewalLines(normalizeRenewalLines([...current, ...incoming]));
  priceRenewalOrder(merged, { localPreview: true });
  return merged;
}

// Old add events merged matching packs. Reproduce their IDs and links without
// trying to sell the archived items under the current pricing contract.
export function mergeRenewalLines(normalized: RenewalSelection[]): RenewalSelection[] {
  const merged: RenewalSelection[] = [];
  const aliases = new Map<string, string>();
  for (const original of normalized) {
    const line = {
      ...original,
      ...(original.parentLineId
        ? {
            parentLineId:
              aliases.get(original.parentLineId) || original.parentLineId,
          }
        : {}),
    };
    const existing = merged.find(
      (l) => identity(l) === identity(line) && l.mode !== "singles",
    );
    if (existing) {
      existing.quantity += line.quantity;
      aliases.set(line.lineId, existing.lineId);
    } else merged.push(line);
  }
  return merged;
}
export function removeRenewalLine(
  lines: readonly RenewalSelection[],
  lineId: string,
) {
  return lines.filter((l) => l.lineId !== lineId && l.parentLineId !== lineId);
}
export const MOCHI_RESELECTION_KEY = "verygood-au-mochi-reselection";
export function isRetiredAlmond(line?: RenewalSelection) {
  return line?.offerId === "almond-chocoball-80g" && line.almondPackaging === "triangle-box";
}
export function isPreviousMochi(line: RenewalSelection) {
  const counts = line?.flavourCounts || {};
  return line?.offerId === "mochi" && (
    !["gift-four", "singles"].includes(line.mode || "") || "counts" in line ||
    Object.hasOwn(counts, "amande") || Object.hasOwn(counts, "mandarin")
  );
}

// Only replay a six-flavour cart when none of its chosen flavours was retired.
// Never translate a purchased Mandarin into Mango, even though the prices match.
export function restoreCartSelection(line: RenewalSelection): RenewalSelection | null {
  // v3 serialized the implicit dark base on every Pavé cake. It is not
  // a selectable finish in v4. Never rewrite a Milk or a retired size.
  if (line.offerId === "pave-cake" && line.chocolateType === "dark" &&
      (line.size === "6in" || line.size === "8in")) {
    const active = { ...line };
    delete active.chocolateType;
    return active;
  }
  if (!isPreviousMochi(line)) return line;
  const counts: Record<string, number> = line.flavourCounts || {};
  if (counts.mandarin !== 0 || Object.hasOwn(counts, "amande")) return null;
  try {
    const [stored] = normalizeRenewalLines([line], { storedOnly: true });
    const flavourCounts = Object.fromEntries(
      MOCHI_FLAVOURS.map(({ id }) => [id, counts[id] ?? 0]),
    ) as MochiCounts;
    return { ...stored, flavourCounts };
  } catch { return null; }
}

export function isRetiredCake(line: RenewalSelection) {
  return RENEWAL_OFFERS[line.offerId]?.retired === true ||
    (["pave-cake", "brownie-whole"].includes(line.offerId) && (line.size === "4in" || line.size === "10in"));
}

function emptySelections() {
  return {
    lines: [] as RenewalSelection[], retiredCakes: [] as RenewalSelection[],
    retiredMochi: [] as RenewalSelection[], retiredPave: [] as RenewalSelection[], retiredAlmond: [] as RenewalSelection[],
  };
}

// Events can add an extra to a cake from an earlier event. Classify the
// parents first, even if a child precedes its parent in the saved array.
export function splitSavedRenewalLines(saved: RenewalSelection[], earlierCakes: RenewalSelection[] = []) {
  const result = emptySelections();
  if (new Set(saved.map(line => line.lineId)).size !== saved.length) throw Error("INVALID_LINE_ID");
  const cakeIds = new Set([...earlierCakes, ...saved].filter(isRetiredCake).map(line => line.lineId));
  const milkIds = new Set(saved.filter(line => line.offerId === "pave-cake" && line.chocolateType === "milk")
    .map(line => line.lineId));
  for (const line of saved) {
    const parent = RENEWAL_OFFERS[line.offerId]?.addon && line.parentLineId;
    if (isRetiredCake(line) || (parent && cakeIds.has(parent))) result.retiredCakes.push(line);
    else if (milkIds.has(line.lineId)) result.retiredPave.push(line);
    else if (parent && milkIds.has(parent)) continue;
    else if (isRetiredAlmond(line)) result.retiredAlmond.push(line);
    else {
      const restored = restoreCartSelection(line);
      if (restored) result.lines.push(restored);
      else result.retiredMochi.push(line);
    }
  }
  return result;
}

export function inspectRenewalCart(raw: string | null) {
  try {
    const value = JSON.parse(raw || "null");
    if (value?.version !== 1 || !Array.isArray(value.lines)) return emptySelections();
    const result = splitSavedRenewalLines(value.lines);
    if (result.lines.length) {
      result.lines = normalizeRenewalLines(result.lines);
      priceRenewalOrder(result.lines, { localPreview: true });
    }
    return result;
  } catch { return emptySelections(); }
}

// A payment return can refer to the bag before the menu changed. Use the
// same representation for removal and for recognizing a completed removal.
export function renewalSubmissionLines(lines: readonly RenewalSelection[]) {
  const { lines: active, retiredCakes } = splitSavedRenewalLines([...lines]);
  return [...(active.length ? addRenewalLines([], active) : []), ...retiredCakes];
}

// Re-selection links restore options for review at current prices; they never submit an order.
export function renewalSelectionHref(line: RenewalSelection, editId?: string): string | null {
  const card = Object.values(RENEWAL_CARDS).flat().find(card => card.offers.includes(line.offerId));
  if (!card || (!["gateau-cupcakes", "almond", "smore-bouquet", "christmas-gift-set", "dot-cake"].includes(card.id) && !["pave-cake", "brownie-whole", "brownie-loaf", "pound-cake"].includes(line.offerId))) return null;
  const url = new URL(card.href, "https://local.invalid");
  url.searchParams.set("offer", isRetiredAlmond(line) ? "almond-triangle-60g" : line.offerId);
  if (card.id !== "dot-cake") {
    for (const key of ["size", "finish", "chocolateType"] as const) {
      if (key === "chocolateType" && line.offerId === "pave-cake" && line.chocolateType === "dark") continue;
      if (line[key]) url.searchParams.set(key, line[key]);
    }
  }
  url.searchParams.set("quantity", String(line.quantity));
  if (card.id === "gateau-cupcakes" && line.individualPackaging) url.searchParams.set("wrap", "1");
  if (editId) url.searchParams.set("edit", editId);
  return url.pathname + url.search;
}
export function parseRenewalCart(raw: string | null): RenewalSelection[] {
  return inspectRenewalCart(raw).lines;
}
export function replaceRenewalLines(current: readonly RenewalSelection[], id: string, incoming: RenewalSelection[]) {
  return addRenewalLines(removeRenewalLine(current, id), incoming);
}
export function splitMochiSingles(line: RenewalSelection, counts: MochiCounts, boxId: string) {
  const source = normalizeRenewalLines([line])[0];
  if (source.offerId !== "mochi" || source.mode !== "singles" || source.lineId === boxId) throw new Error("INVALID_MOCHI_MODE");
  const box: RenewalSelection = { lineId: boxId, offerId: "mochi", mode: "gift-four", flavourCounts: counts, quantity: 1, individualPackaging: false };
  priceRenewalOrder([source, box]);
  const rest = Object.fromEntries(MOCHI_FLAVOURS.map(({ id }) => {
    if (counts[id] > source.flavourCounts![id]) throw new Error("INVALID_MOCHI_COUNTS");
    return [id, source.flavourCounts![id] - counts[id]];
  })) as MochiCounts;
  const remaining = Object.values(rest).some(n => n > 0) ? { ...source, flavourCounts: rest } : null;
  return { box, remaining };
}
export function subtractRenewalSubmission(
  current: readonly RenewalSelection[],
  submitted: readonly RenewalSelection[],
): RenewalSelection[] {
  const remaining = current.flatMap((line) => {
    const sent = submitted.find(
      (s) => s.lineId === line.lineId && identity(s) === identity(line),
    );
    if (!sent) return [line];
    const quantity = line.quantity - sent.quantity;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
  return remaining.filter(
    (l) =>
      !l.parentLineId || remaining.some((p) => p.lineId === l.parentLineId),
  );
}
