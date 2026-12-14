import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';

const DESTINATION_COORDINATES = {
  'Angola Hall': { latitude: 7.52181, longitude: 4.51247 },
  'Mozambique Hall': { latitude: 7.52286, longitude: 4.51413 },
  'Moremi Hall': { latitude: 7.51965, longitude: 4.5186 },
  'Awolowo Hall': { latitude: 7.5193, longitude: 4.51235 },
  'Fajuyi Hall': { latitude: 7.51768, longitude: 4.51761 },
};

const ROUTING_BASE_URL = (
  import.meta.env.VITE_OSRM_BASE_URL || 'https://router.project-osrm.org'
).replace(/\/+$/, '');
const ROUTE_REFRESH_INTERVAL_MS = 30_000;

function pointFromLocation(location) {
  if (location?.latitude == null || location?.longitude == null) return null;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return { latitude, longitude };
}

function destinationName(destination) {
  if (typeof destination === 'string') return destination;
  return destination?.hostel || destination?.address || '';
}

export function TrackingMap({ location, destination }) {
  const mapElement = useRef(null);
  const mapInstance = useRef(null);
  const leafletLibrary = useRef(null);
  const riderMarker = useRef(null);
  const destinationMarker = useRef(null);
  const routeLayer = useRef(null);
  const hasFittedRoute = useRef(false);
  const latestRiderPoint = useRef(null);
  const initialCenter = useRef(
    riderPoint
      ? [riderPoint.latitude, riderPoint.longitude]
      : [7.52, 4.54],
  );
  const [mapError, setMapError] = useState('');
  const [routeError, setRouteError] = useState('');
  const [route, setRoute] = useState(null);
  const [leafletReady, setLeafletReady] = useState(false);

  const riderPoint = pointFromLocation(location);
  const selectedDestination = destinationName(destination);
  const destinationPoint = DESTINATION_COORDINATES[selectedDestination] || null;
  const riderLatitude = riderPoint?.latitude;
  const riderLongitude = riderPoint?.longitude;
  const destinationLatitude = destinationPoint?.latitude;
  const destinationLongitude = destinationPoint?.longitude;

  useEffect(() => {
    latestRiderPoint.current =
      riderLatitude == null || riderLongitude == null
        ? null
        : { latitude: riderLatitude, longitude: riderLongitude };
  }, [riderLatitude, riderLongitude]);

  useEffect(() => {
    if (!mapElement.current) return undefined;
    let active = true;
    import('leaflet')
      .then(({ default: L }) => {
        if (!active || !mapElement.current) return;
        try {
          leafletLibrary.current = L;
          const map = L.map(mapElement.current, {
            scrollWheelZoom: false,
          }).setView(initialCenter.current, 15);
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
          }).addTo(map);
          mapInstance.current = map;
          setLeafletReady(true);
        } catch (error) {
          setMapError(
            error instanceof Error
              ? error.message
              : 'The map could not be loaded.',
          );
        }
      })
      .catch((error) => {
        if (active) {
          setMapError(
            error instanceof Error
              ? error.message
              : 'The map could not be loaded.',
          );
        }
      });

    return () => {
      active = false;
      mapInstance.current?.remove();
      mapInstance.current = null;
      leafletLibrary.current = null;
      riderMarker.current = null;
      destinationMarker.current = null;
      routeLayer.current = null;
      hasFittedRoute.current = false;
    };
  }, []);

  useEffect(() => {
    const L = leafletLibrary.current;
    const map = mapInstance.current;
    if (
      !leafletReady ||
      !L ||
      !map ||
      riderLatitude == null ||
      riderLongitude == null
    ) return;
    const riderPosition = [riderLatitude, riderLongitude];

    if (!riderMarker.current) {
      riderMarker.current = L.circleMarker(riderPosition, {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: '#0b8d5d',
          fillOpacity: 1,
        })
        .bindTooltip('Rider')
        .addTo(map);
    } else {
      riderMarker.current.setLatLng(riderPosition);
    }

    if (destinationLatitude != null && destinationLongitude != null) {
      const dropoffPosition = [destinationLatitude, destinationLongitude];
      if (!destinationMarker.current) {
        destinationMarker.current = L.circleMarker(dropoffPosition, {
            radius: 8,
            color: '#ffffff',
            weight: 2,
            fillColor: '#f0ad00',
            fillOpacity: 1,
          })
          .bindTooltip(selectedDestination)
          .addTo(map);
      } else {
        destinationMarker.current.setLatLng(dropoffPosition);
        destinationMarker.current.setTooltipContent(selectedDestination);
      }
    } else if (destinationMarker.current) {
      destinationMarker.current.remove();
      destinationMarker.current = null;
    }
  }, [
    riderLatitude,
    riderLongitude,
    destinationLatitude,
    destinationLongitude,
    selectedDestination,
    leafletReady,
  ]);

  useEffect(() => {
    if (destinationLatitude == null || destinationLongitude == null) {
      return undefined;
    }

    let active = true;
    let requestPending = false;
    const controller = new AbortController();
    const target = {
      latitude: destinationLatitude,
      longitude: destinationLongitude,
    };
    const updateRoute = async () => {
      const currentRider = latestRiderPoint.current;
      if (!currentRider || requestPending) return;
      requestPending = true;
      setRouteError('');
      try {
        const coordinates = [
          `${currentRider.longitude},${currentRider.latitude}`,
          `${target.longitude},${target.latitude}`,
        ].join(';');
        const params = new URLSearchParams({
          overview: 'full',
          geometries: 'geojson',
          steps: 'false',
        });
        const response = await fetch(
          `${ROUTING_BASE_URL}/route/v1/driving/${coordinates}?${params}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error('The OSRM routing service is unavailable.');
        }
        const result = await response.json();
        const bestRoute = result.code === 'Ok' ? result.routes?.[0] : null;
        if (
          !bestRoute?.geometry ||
          !Number.isFinite(bestRoute.duration) ||
          !Number.isFinite(bestRoute.distance)
        ) {
          throw new Error('OSRM could not find a road route to this hall.');
        }
        if (active) {
          setRoute({
            geometry: bestRoute.geometry,
            duration: bestRoute.duration,
            distance: bestRoute.distance,
            destinationKey: `${target.latitude},${target.longitude}`,
          });
        }
      } catch (error) {
        if (active && error.name !== 'AbortError') {
          setRouteError(
            error instanceof Error
              ? error.message
              : 'Route and ETA are temporarily unavailable.',
          );
        }
      } finally {
        requestPending = false;
      }
    };

    updateRoute();
    const timer = window.setInterval(
      updateRoute,
      ROUTE_REFRESH_INTERVAL_MS,
    );
    return () => {
      active = false;
      window.clearInterval(timer);
      controller.abort();
    };
  }, [
    destinationLatitude,
    destinationLongitude,
  ]);

  useEffect(() => {
    const L = leafletLibrary.current;
    const map = mapInstance.current;
    if (!leafletReady || !L || !map) return;
    routeLayer.current?.remove();
    routeLayer.current = null;
    const destinationKey =
      destinationLatitude == null || destinationLongitude == null
        ? ''
        : `${destinationLatitude},${destinationLongitude}`;
    if (
      !destinationKey ||
      route?.destinationKey !== destinationKey ||
      !route.geometry
    ) return;

    routeLayer.current = L.geoJSON(route.geometry, {
      style: { color: '#0b8d5d', weight: 5, opacity: 0.85 },
    }).addTo(map);
    const bounds = routeLayer.current.getBounds();
    if (bounds.isValid() && !hasFittedRoute.current) {
      map.fitBounds(bounds.pad(0.15), { maxZoom: 16 });
      hasFittedRoute.current = true;
    }
  }, [route, destinationLatitude, destinationLongitude, leafletReady]);

  if (!riderPoint) return null;

  const destinationKey = destinationPoint
    ? `${destinationLatitude},${destinationLongitude}`
    : '';
  const currentRoute =
    route?.destinationKey === destinationKey ? route : null;
  const etaMinutes = currentRoute
    ? Math.ceil(currentRoute.duration / 60)
    : null;
  const routeKilometres = currentRoute
    ? (currentRoute.distance / 1000).toFixed(1)
    : null;

  return (
    <>
      <div
        ref={mapElement}
        className="tracking-map"
        role="region"
        aria-label="Live rider location and delivery route"
      />
      {mapError && <p className="note" role="status">{mapError}</p>}
      {destinationPoint && currentRoute && (
        <p className="note" role="status">
          Estimated road time: about {etaMinutes} min · {routeKilometres} km.
          This estimate does not include live traffic.
        </p>
      )}
      {destinationPoint && !currentRoute && !routeError && (
        <p className="note" role="status">Calculating the road route and ETA…</p>
      )}
      {destinationPoint && routeError && (
        <p className="note" role="status">{routeError}</p>
      )}
      {!destinationPoint && (
        <p className="note" role="status">
          Live rider location is shown. Route and ETA are available for the
          mapped campus halls; this destination does not have a fixed map pin.
        </p>
      )}
      <p className="note">
        Map data © OpenStreetMap contributors. Routes provided by OSRM.
      </p>
    </>
  );
}

export default TrackingMap;
