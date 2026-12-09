export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const shortHash = (hash: string) => hash.slice(0, 12);
