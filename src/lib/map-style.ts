import type {
  DataDrivenPropertyValueSpecification,
  LayerSpecification,
  StyleSpecification,
} from "maplibre-gl";

export const ROUTE_SOURCE = "service-route";
export const ROUTE_ARROW_IMAGE = "service-route-arrow";

type Paint = Record<string, unknown>;
type LooseLayer = { id: string; type: string; paint?: Paint; layout?: Paint; filter?: unknown[] };

/** Both road appearances use the exact same active route, including its trimmed start. */
export function routeGeoJSON(path: [number, number][] | null | undefined, cockpit: boolean) {
  return {
    type: "FeatureCollection" as const,
    features:
      path && path.length >= 2
        ? [
            {
              type: "Feature" as const,
              properties: { cockpit },
              geometry: {
                type: "LineString" as const,
                coordinates: path.map(([lat, lng]) => [lng, lat]),
              },
            },
          ]
        : [],
  };
}

/** Servis haritasında işe yaramayan katmanlar: çizilmezler, telefonu yormazlar. */
const DROPPED = new Set([
  "landcover_ice_shelf",
  "landcover_glacier",
  "water_name",
  "aeroway-taxiway",
  "aeroway-runway-casing",
  "aeroway-area",
  "aeroway-runway",
  "road_area_pier",
  "road_pier",
  "road_oneway",
  "road_oneway_opposite",
  "railway_transit",
  "railway_transit_dashline",
  "railway_minor",
  "railway_minor_dashline",
  "railway_dashline",
  "boundary_state",
  "boundary_country_z0-4",
  "boundary_country_z5-",
  "place_state",
  "place_country_other",
  "place_country_minor",
  "place_country_major",
]);

/** Hazır koyu stil neredeyse siyah; uygulamanın lacivert gece paletine çekilir. */
const TINT: Record<string, Paint> = {
  background: { "background-color": "#0a1322" },
  water: { "fill-color": "#0c3358" },
  waterway: { "line-color": "#0c3358" },
  landuse_residential: { "fill-color": "#0f1a2c" },
  landuse_park: { "fill-color": "#11301f" },
  landcover_wood: { "fill-color": "#11301f" },
  building: { "fill-color": "#18233a", "fill-outline-color": "#24324d" },
  highway_path: { "line-color": "#253349" },
  highway_minor: { "line-color": "#2f405c" },
  highway_major_casing: { "line-color": "#0a1322" },
  highway_major_inner: { "line-color": "#46597a" },
  highway_major_subtle: { "line-color": "#3a4b69" },
  highway_motorway_casing: { "line-color": "#0a1322" },
  highway_motorway_inner: { "line-color": "#607aa6" },
  highway_motorway_subtle: { "line-color": "#46597a" },
  railway: { "line-color": "#2a3854" },
  highway_name_other: { "text-color": "#9db0d0", "text-halo-color": "#0a1322" },
  highway_name_motorway: { "text-color": "#b9c8e2" },
};

const LABEL_PAINT: Paint = {
  "text-color": "#c5d2ea",
  "text-halo-color": "rgba(8,14,26,0.85)",
};

const zoomRamp = (...stops: number[]) => ["interpolate", ["exponential", 1.4], ["zoom"], ...stops];

function routeLayers(): LooseLayer[] {
  const layout = { "line-cap": "round", "line-join": "round" };
  return [
    {
      id: "service-route-glow",
      type: "line",
      layout,
      paint: {
        "line-color": "#ffb300",
        "line-width": zoomRamp(9, 12, 13, 18, 16, 28, 19, 46),
        "line-blur": zoomRamp(9, 8, 16, 16, 19, 24),
        "line-opacity": 0.5,
      },
    },
    {
      id: "service-route-casing",
      type: "line",
      layout,
      paint: {
        "line-color": "#fff8e1",
        "line-width": zoomRamp(9, 6.5, 13, 9.5, 16, 14.5, 19, 24),
      },
    },
    {
      id: "service-route-line",
      type: "line",
      layout,
      paint: {
        "line-color": "#ffb300",
        "line-width": zoomRamp(9, 4.5, 13, 6.5, 16, 11, 19, 19),
      },
    },
    {
      id: "service-route-arrows",
      type: "symbol",
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": zoomRamp(12, 60, 17, 110),
        "icon-image": ROUTE_ARROW_IMAGE,
        "icon-size": zoomRamp(12, 0.6, 16, 1, 19, 1.6),
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
      },
    },
  ].map((layer) => ({
    ...layer,
    source: ROUTE_SOURCE,
    filter: ["!=", ["get", "cockpit"], true],
    ...(layer.type === "symbol" ? { minzoom: 12 } : {}),
  }));
}

/** Road edges and the dashed divider are drawn on the route, never on a second path. */
function cockpitRoadLayers(): LooseLayer[] {
  const width = zoomRamp(9, 9, 13, 15, 16, 30, 19, 70, 22, 180);
  const asphaltWidth = zoomRamp(9, 7, 13, 12, 16, 26, 19, 64, 22, 168);
  const layout = { "line-cap": "round", "line-join": "round" };
  return [
    {
      id: "cockpit-road-shoulder",
      type: "line",
      layout,
      paint: {
        "line-color": "#151a20",
        "line-width": zoomRamp(9, 12, 13, 20, 16, 38, 19, 82, 22, 198),
      },
    },
    {
      id: "cockpit-road-edges",
      type: "line",
      layout,
      paint: { "line-color": "#f2f0dd", "line-width": width },
    },
    {
      id: "cockpit-road-asphalt",
      type: "line",
      layout,
      paint: { "line-color": "#41464c", "line-width": asphaltWidth },
    },
    {
      id: "cockpit-road-divider",
      type: "line",
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: {
        "line-color": "#fff8e1",
        "line-width": zoomRamp(9, 1, 13, 1.2, 16, 2, 19, 3, 22, 6),
        "line-dasharray": [3, 5],
      },
    },
  ].map((layer) => ({ ...layer, source: ROUTE_SOURCE, filter: ["==", ["get", "cockpit"], true] }));
}

const BUILDING_HEIGHT = ["coalesce", ["get", "render_height"], 9];
export const BUILDINGS_LAYER = "buildings-3d";

/** Bina yüksekliği; sürücü gözünde binalar alçak silüete iner (çatı üstünden uçma hissi olmasın). */
export function buildingHeight(cockpit = false): DataDrivenPropertyValueSpecification<number> {
  if (cockpit)
    return ["min", BUILDING_HEIGHT, 3] as unknown as DataDrivenPropertyValueSpecification<number>;
  // Alçak yapılar eğik bakışta kaybolmasın diye biraz abartılır.
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    13,
    0,
    14,
    ["*", BUILDING_HEIGHT, 1.25],
  ] as unknown as DataDrivenPropertyValueSpecification<number>;
}

function buildingsLayer(): LooseLayer & Record<string, unknown> {
  return {
    id: BUILDINGS_LAYER,
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 13,
    paint: {
      // Yüksek binalar daha açık: ufuk çizgisi derinlik kazanır.
      "fill-extrusion-color": [
        "interpolate",
        ["linear"],
        BUILDING_HEIGHT,
        0,
        "#243150",
        25,
        "#3a4d74",
        80,
        "#6a84b4",
      ],
      "fill-extrusion-height": buildingHeight(),
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.92,
      "fill-extrusion-vertical-gradient": true,
    },
  };
}

/**
 * Hazır harita stilini çizilmeden önce tek seferde düzenler: gereksiz katmanları atar,
 * gece paletine boyar, güzergâhı, 3D binaları, ışığı ve gökyüzünü ekler.
 */
export function buildMapStyle(base: StyleSpecification): StyleSpecification {
  const layers: LooseLayer[] = [];
  for (const raw of base.layers as LooseLayer[]) {
    if (DROPPED.has(raw.id)) continue;
    const layer: LooseLayer = { ...raw };
    const tint = TINT[raw.id];
    if (tint) layer.paint = { ...raw.paint, ...tint };
    if (raw.id.startsWith("place_")) layer.paint = { ...raw.paint, ...LABEL_PAINT };
    if (raw.id === "landcover_wood" && layer.paint) {
      const { "fill-pattern": _pattern, ...rest } = layer.paint;
      layer.paint = rest;
    }
    // 3D binalar başladığı anda düz bina zemini iki kez çizilmesin.
    if (raw.id === "building") Object.assign(layer, { maxzoom: 13.5 });
    layers.push(layer);
  }

  const firstLabel = layers.findIndex((layer) => layer.type === "symbol");
  const at = firstLabel === -1 ? layers.length : firstLabel;
  const hasTiles = "openmaptiles" in base.sources;
  layers.splice(
    at,
    0,
    ...(hasTiles ? [buildingsLayer()] : []),
    ...routeLayers(),
    ...cockpitRoadLayers(),
  );

  const { ne2_shaded: _unusedRaster, ...sources } = base.sources as Record<
    string,
    StyleSpecification["sources"][string]
  >;

  return {
    ...base,
    sources: {
      ...sources,
      [ROUTE_SOURCE]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: layers as unknown as LayerSpecification[],
    light: { anchor: "viewport", color: "#dbe7ff", intensity: 0.55, position: [1.3, 215, 42] },
    sky: {
      "sky-color": "#070d1c",
      "horizon-color": "#2a3d63",
      "fog-color": "#0f1a2e",
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.8,
      "fog-ground-blend": 0.6,
    },
  };
}
