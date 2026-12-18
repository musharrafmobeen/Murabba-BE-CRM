/** Hard cap of hotspot markers returned per viewport (ticket AC). */
export const MAP_HOTSPOT_LIMIT = 500;

/** Default videos page size when opening a hotspot feed. */
export const MAP_VIDEO_PAGE_SIZE = 20;

export const MAP_VIDEO_MAX_PAGE = 50;

/**
 * Decimal places used to group near-identical pins into one hotspot.
 * 4 ≈ 11m; duplicates at the same listing address collapse.
 */
export const MAP_CLUSTER_PRECISION = 4;
