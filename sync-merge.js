export function diaryData(state) {
  const {format, cycle, versions, refs, entries, settings, handstandMeasurements} = state;
  return {format, cycle, versions, refs, entries, settings, handstandMeasurements};
}

export function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b,key) && sameValue(a[key], b[key]));
}

const emptyPlan = versions => versions.length === 1 && versions[0].plan.length === 0;
const sameInitialPlan = (a,b) => a.length === 1 && b.length === 1 && sameValue(a[0].plan,b[0].plan);

/** Merge using the last shared copy. Compare individual workout fields, including blank values. */
export function mergeDiary(base, local, cloud, choices = []) {
  const conflicts = [];
  function merge(before, here, there, path) {
    if (sameValue(here, there)) return here;
    if (sameValue(here, before)) return there;
    if (sameValue(there, before)) return here;
    const settingsMap = path[0] === 'settings' && (path.length === 1 || (path.length === 2 && ['library','templates'].includes(path[1])));
    // Resolve the complete exercise if a deletion changed the row numbers.
    const reindexed = path[0] === 'entries' && path.length === 2 && here?.setRevision !== there?.setRevision;
    if (!reindexed && (settingsMap || path[0] === 'entries') && here && there && typeof here === 'object' && typeof there === 'object' && !path.includes('snapshot')) {
      const pairs = [];
      const common = before || {};
      for (const key of new Set([...Object.keys(here), ...Object.keys(there), ...Object.keys(common)])) {
        const value = merge(common[key], here[key], there[key], [...path, key]);
        if (value !== undefined) pairs.push([key, value]);
      }
      if (Array.isArray(here)) {
        const sets = [];
        for (const [key, value] of pairs) sets[Number(key)] = value;
        return Array.from(sets, set => set ?? {});
      }
      return Object.fromEntries(pairs);
    }
    const id = JSON.stringify(path);
    const choice = choices.find(item => item.id === id && sameValue(item.here,here) && sameValue(item.there,there));
    if (choice) return choice.side === 'local' ? here : there;
    conflicts.push({id,path,here,there});
    return here;
  }
  const data = diaryData(local);
  for (const field of ['versions','entries','refs','settings','handstandMeasurements']) {
    const here = local[field];
    const there = cloud[field];
    if (field === 'versions' && sameInitialPlan(here,there)) {
      data.versions = there;
    } else if (field === 'versions' && !base && (emptyPlan(here) || emptyPlan(there))) {
      data.versions = emptyPlan(here) ? there : here;
    } else {
      const previous = base?.[field] ?? (Array.isArray(here) ? [] : {});
      data[field] = merge(previous,here,there,[field]);
    }
  }
  return {data, conflicts};
}
