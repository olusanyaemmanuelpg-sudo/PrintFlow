import { useEffect, useRef, useState } from 'react';

let googleMapsPromise;

function loadGoogleMaps(apiKey) {
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (!googleMapsPromise) {
    googleMapsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.defer = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&libraries=maps`;
      script.onload = () => {
        if (window.google?.maps?.Map) resolve(window.google.maps);
        else reject(new Error('Google Maps did not load.'));
      };
      script.onerror = () => {
        googleMapsPromise = null;
        reject(new Error('Google Maps could not be loaded.'));
      };
      document.head.appendChild(script);
    });
  }
  return googleMapsPromise;
}

export function TrackingMap({ location }) {
  const mapElement = useRef(null);
  const mapInstance = useRef(null);
  const marker = useRef(null);
  const [mapError, setMapError] = useState('');
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const latitude = location?.latitude;
  const longitude = location?.longitude;

  useEffect(() => {
    let active = true;
    if (latitude == null || longitude == null || !apiKey || !mapElement.current) {
      return undefined;
    }
    loadGoogleMaps(apiKey)
      .then((maps) => {
        if (!active || !mapElement.current) return;
        const position = {
          lat: Number(latitude),
          lng: Number(longitude),
        };
        if (!mapInstance.current) {
          mapInstance.current = new maps.Map(mapElement.current, {
            center: position,
            zoom: 16,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
        } else {
          mapInstance.current.panTo(position);
        }
        if (!marker.current) {
          marker.current = new maps.Marker({
            map: mapInstance.current,
            position,
            title: 'Rider’s latest shared location',
          });
        } else {
          marker.current.setPosition(position);
        }
      })
      .catch((error) => {
        if (active) {
          setMapError(error instanceof Error ? error.message : 'Map unavailable.');
        }
      });
    return () => {
      active = false;
    };
  }, [apiKey, latitude, longitude]);

  if (!location) return null;
  if (!apiKey) {
    return (
      <p className="note">
        Live coordinates are available below. Configure
        VITE_GOOGLE_MAPS_API_KEY to show the Google map; Google will receive the
        coordinates shown here.
      </p>
    );
  }
  return (
    <>
      <div
        ref={mapElement}
        className="tracking-map"
        role="region"
        aria-label="Rider’s latest shared location on Google Maps"
      />
      {mapError && <p className="note" role="status">{mapError}</p>}
      <p className="note">Map display uses Google Maps and may incur provider charges.</p>
    </>
  );
}

export default TrackingMap;
