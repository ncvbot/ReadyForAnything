// Trip input shared with the routing and backend steps.
// Trips are A to B: one origin, one destination ("stops" holds exactly one entry).

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

export interface Stop extends Place {
  /** Optional: arrival time (ISO with offset). Default: the ETA at the end of the path. */
  arrive_at?: string;
  /** Optional: Tavily query for this place. Default is built from the place name. */
  search_query?: string;
}

export interface PathPoint {
  lat: number;
  lon: number;
  eta: string; // ISO time with offset
  road: string;
}

export interface Trip {
  trip_id: string;
  depart_at: string; // ISO time with offset; must be from now to 48 hours ahead
  /** Optional: start point. Only needed when path is empty, so the test router can fill it. */
  origin?: Place;
  stops: [Stop];
  path: PathPoint[];
}
