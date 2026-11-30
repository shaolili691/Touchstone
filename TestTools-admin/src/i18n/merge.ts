const isObject = (v: any) => v && typeof v === 'object' && !Array.isArray(v);

/** Deep merge of message trees: keys in `over` win, nested objects are merged instead of replaced. */
export const mergeMessages = (base: any, over: any): any => {
  const out: any = { ...base };
  Object.keys(over || {}).forEach((k) => { out[k] = isObject(base?.[k]) && isObject(over[k]) ? mergeMessages(base[k], over[k]) : over[k]; });
  return out;
};
