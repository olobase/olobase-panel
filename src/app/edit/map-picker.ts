import { Component, ElementRef, OnDestroy, afterNextRender, effect, inject, input, output, viewChild } from '@angular/core';
import type * as Leaflet from 'leaflet';

import { siteConfig } from '../core/site-config';

export interface PickedPoint {
  lat: number;
  lon: number;
  precision: number;
}

/** The precision (degrees) a zoom level suggests: about one screen pixel. */
export function precisionForZoom(zoom: number): number {
  if (zoom >= 16) return 0.00001;
  if (zoom >= 13) return 0.0001;
  if (zoom >= 10) return 0.001;
  if (zoom >= 7) return 0.01;
  if (zoom >= 4) return 0.1;
  return 1;
}

/** The zoom level that shows a precision well. */
export function zoomForPrecision(precision: number): number {
  if (!(precision > 0)) return 13;
  if (precision <= 0.00001) return 17;
  if (precision <= 0.0001) return 15;
  if (precision <= 0.001) return 12;
  if (precision <= 0.01) return 9;
  if (precision <= 0.1) return 6;
  return 3;
}

/** Rounds a coordinate to the digits a precision has (0.001 → 3 digits). */
export function roundTo(value: number, precision: number): number {
  const digits = precision > 0 ? Math.max(0, Math.min(9, Math.ceil(-Math.log10(precision)))) : 6;
  return Number(value.toFixed(digits));
}

let cssLoaded = false;

/** Loads Leaflet's stylesheet once, when the first map opens. */
function loadCss(): void {
  if (cssLoaded) return;
  cssLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'leaflet.css';
  document.head.appendChild(link);
}

/**
 * A map to pick a point on Earth: click to place the marker, drag it to
 * move it. The precision follows the zoom level at the time of the click.
 * Leaflet and the tiles load only when the map is shown.
 */
@Component({
  selector: 'ob-map-picker',
  template: `
    <div class="map" #map role="application" aria-label="Map: click to set the coordinates"></div>
    <p class="muted hint">Click the map to set the point, or drag the marker. Zoom in for more precision.</p>
  `,
  styles: `
    :host { display: block; flex: 1 1 100%; width: 100%; }
    .map { isolation: isolate; height: 18rem; border: 1px solid var(--line-strong); border-radius: 6px; }
    .hint { font-size: 0.82rem; margin: 0.25rem 0 0; }
    :host ::ng-deep .ob-pin {
      width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%;
      background: var(--accent); border: 3px solid #fff; box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
    }
    :host ::ng-deep .leaflet-container { font: inherit; }
  `,
})
export class MapPicker implements OnDestroy {
  private readonly el = viewChild.required<ElementRef<HTMLElement>>('map');
  readonly lat = input<number>(NaN);
  readonly lon = input<number>(NaN);
  readonly precision = input<number>(0.0001);
  readonly pick = output<PickedPoint>();

  private L?: typeof Leaflet;
  private map?: Leaflet.Map;
  private marker?: Leaflet.Marker;

  constructor() {
    afterNextRender(async () => {
      loadCss();
      // Leaflet is a CommonJS module: the production build has it only under `default`.
      const module = await import('leaflet');
      const L = (this.L = (module as { default?: typeof Leaflet }).default ?? module);
      const has = Number.isFinite(this.lat()) && Number.isFinite(this.lon());
      const map = (this.map = L.map(this.el().nativeElement, { worldCopyJump: true }).setView(
        has ? [this.lat(), this.lon()] : [20, 0],
        has ? zoomForPrecision(this.precision()) : 2,
      ));
      L.tileLayer(siteConfig().mapTiles, { attribution: siteConfig().mapAttribution, maxZoom: 19 }).addTo(map);
      map.attributionControl.setPrefix(false);
      map.on('click', (e: Leaflet.LeafletMouseEvent) => this.choose(e.latlng));
      this.place();
    });
    // Coordinates typed into the fields move the marker.
    effect(() => {
      this.lat();
      this.lon();
      this.place();
    });
  }

  ngOnDestroy(): void {
    this.map?.remove();
  }

  private choose(at: Leaflet.LatLng): void {
    const precision = precisionForZoom(this.map!.getZoom());
    const p = at.wrap();
    this.pick.emit({ lat: roundTo(p.lat, precision), lon: roundTo(p.lng, precision), precision });
  }

  private place(): void {
    const L = this.L;
    if (!L || !this.map) return;
    const lat = this.lat();
    const lon = this.lon();
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      this.marker?.remove();
      this.marker = undefined;
      return;
    }
    if (!this.marker) {
      this.marker = L.marker([lat, lon], {
        draggable: true,
        keyboard: true,
        title: 'Drag to move',
        icon: L.divIcon({ className: 'ob-pin', iconSize: undefined }),
      }).addTo(this.map);
      this.marker.on('dragend', () => this.choose(this.marker!.getLatLng()));
      if (!this.map.getBounds().contains([lat, lon])) this.map.panTo([lat, lon]);
    } else {
      this.marker.setLatLng([lat, lon]);
    }
  }
}
