"use client";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { needsRecenter } from "../geofence";

/** OSM map with a draggable pin and the geofence circle. Coordinates are decimal-degree strings (7 dp). */
const pin = L.divIcon({
  className: "",
  html: '<span class="block size-[22px] rounded-full border-[3px] border-gold-500 bg-ink-950 shadow-md"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const CAIRO: [number, number] = [30.0444, 31.2357];
const fmt = (n: number) => n.toFixed(7);

function Clicks({ onPick }: { onPick: (lat: string, lng: string) => void }) {
  useMapEvents({ click: (e) => onPick(fmt(e.latlng.lat), fmt(e.latlng.lng)) });
  return null;
}

/** The map keeps its first centre by itself: follow a pin set by search, location or typing. */
function Follow({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    if (needsRecenter(map.getBounds().contains([lat, lng]), map.getZoom()))
      map.setView([lat, lng], Math.max(map.getZoom(), 17));
  }, [map, lat, lng]);
  return null;
}

export default function GeofenceMap({
  lat,
  lng,
  radiusM,
  onPick,
  label,
  readOnly,
}: {
  lat: string | null;
  lng: string | null;
  radiusM: number;
  onPick?: (lat: string, lng: string) => void;
  label: string;
  readOnly?: boolean;
}) {
  const center = useMemo<[number, number]>(() => (lat && lng ? [Number(lat), Number(lng)] : CAIRO), [lat, lng]);
  const has = !!lat && !!lng;
  return (
    <div
      role="region"
      aria-label={label}
      className="h-72 w-full overflow-hidden rounded-2xl border border-ink-200"
      dir="ltr"
    >
      <MapContainer
        key={has ? "set" : "unset"}
        center={center}
        zoom={has ? 17 : 11}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {has ? (
          <>
            <Follow lat={center[0]} lng={center[1]} />
            <Marker
              position={center}
              icon={pin}
              title={label}
              alt={label}
              keyboard={!readOnly}
              draggable={!readOnly}
              eventHandlers={{
                dragend: (e) => {
                  const p = (e.target as L.Marker).getLatLng();
                  onPick?.(fmt(p.lat), fmt(p.lng));
                },
              }}
            />
            <Circle
              center={center}
              radius={radiusM}
              className="geofence-circle"
              pathOptions={{ weight: 2, fillOpacity: 0.12 }}
            />
          </>
        ) : null}
        {!readOnly && onPick ? <Clicks onPick={onPick} /> : null}
      </MapContainer>
    </div>
  );
}
