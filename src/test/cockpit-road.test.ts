import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { StyleSpecification } from "maplibre-gl";
import { buildMapStyle, routeGeoJSON, ROUTE_SOURCE } from "@/lib/map-style";
import { getStops, resolveRoute } from "@/lib/stops";
import { useTrimmedRoutePath } from "@/lib/passed-stops";

describe("cockpit active road", () => {
  it("replaces the road even when a changed detour has the same start and point count", () => {
    const original: [number, number][] = [
      [39.94, 32.65],
      [39.95, 32.66],
      [39.96, 32.6],
    ];
    const changed: [number, number][] = [
      [39.94, 32.65],
      [39.97, 32.67],
      [39.96, 32.6],
    ];
    const { result, rerender } = renderHook(({ path }) => useTrimmedRoutePath(path, null), {
      initialProps: { path: original },
    });
    expect(result.current).toEqual(original);
    rerender({ path: changed });
    expect(result.current).toEqual(changed);
  });
  it("keeps precisely the yellow route geometry when entering and leaving cockpit", () => {
    const path: [number, number][] = [
      [39.94, 32.65],
      [39.95, 32.66],
      [39.96, 32.6],
    ];
    expect(routeGeoJSON(path, true).features[0]?.geometry).toEqual(
      routeGeoJSON(path, false).features[0]?.geometry,
    );
    expect(routeGeoJSON(path, true).features[0]?.geometry.coordinates).toEqual([
      [32.65, 39.94],
      [32.66, 39.95],
      [32.6, 39.96],
    ]);
  });

  it("does not draw an obsolete road when the new route is absent or too short", () => {
    for (const path of [null, undefined, [], [[39.94, 32.65]] as [number, number][]]) {
      expect(routeGeoJSON(path, true).features).toEqual([]);
    }
  });

  it("uses the chosen start and excludes skipped stops with their linked detours", () => {
    const stops = resolveRoute(
      getStops().filter((s) => s.active),
      "pazar-sokak",
      new Set(["414-cadde"]),
    );
    expect(stops[0]?.id).toBe("pazar-sokak");
    for (const id of ["baslangic", "414-cadde", "r10", "r11", "r12", "r13"]) {
      expect(stops.map((s) => s.id)).not.toContain(id);
    }
    const path: [number, number][] = stops.map((s) => [s.lat, s.lng]);
    expect(routeGeoJSON(path, true).features[0]?.geometry).toEqual(
      routeGeoJSON(path, false).features[0]?.geometry,
    );
  });

  it("prebuilds both appearances on one source with mutually exclusive mode filters", () => {
    const base: StyleSpecification = { version: 8, sources: {}, layers: [] };
    const layers = buildMapStyle(base).layers.filter(
      (l) => "source" in l && l.source === ROUTE_SOURCE,
    );
    expect(layers).toHaveLength(8);
    for (const layer of layers) {
      expect("filter" in layer && layer.filter).toEqual([
        layer.id.startsWith("cockpit-") ? "==" : "!=",
        ["get", "cockpit"],
        true,
      ]);
    }
  });
});
