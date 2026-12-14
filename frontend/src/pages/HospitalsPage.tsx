import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, ExternalLink, MapPin, Navigation, Phone, PhoneCall, Star } from 'lucide-react';
import { SkeletonCard } from '../components/ProtectedRoute';
import { apiFetch } from '../lib/api';

interface HospitalItem {
  googlePlaceId: string | null;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  phone: string | null;
  website: string | null;
  departments?: string[];
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  directionsUrl: string;
  source: string;
  sourceName?: string;
}

export const HospitalsPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 12.9141, lng: 74.856 });
  const [selected, setSelected] = useState<HospitalItem | null>(null);
  const [geoMsg, setGeoMsg] = useState('Centered on Mangaluru, Karnataka');

  const { data, isLoading } = useQuery<{
    configured: boolean;
    fallbackNotice?: string;
    attribution?: string;
    emergencyDisclaimer: string;
    hospitals: HospitalItem[];
    officialDirectory?: HospitalItem[];
  }>({
    queryKey: ['hospitals-nearby', coords.lat, coords.lng, search],
    queryFn: () =>
      apiFetch(
        `/hospitals/nearby?lat=${coords.lat}&lng=${coords.lng}&q=${encodeURIComponent(search)}`,
        { skipAuth: true }
      ),
  });

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setGeoMsg('Geolocation unavailable in this browser.');
      return;
    }
    setGeoMsg('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoMsg('Showing hospitals sorted by distance from your location.');
      },
      () => setGeoMsg('Location permission declined. Showing Mangaluru center.')
    );
  };

  const mapLat = selected?.latitude ?? coords.lat;
  const mapLng = selected?.longitude ?? coords.lng;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Emergency Disclaimer Banner */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
          <span>
            <strong>Emergency Notice:</strong> LightCare is not an emergency medical service. In life-threatening emergencies, call ambulance/emergency services immediately.
          </span>
        </div>
        <div className="flex gap-2">
          <a href="tel:108" className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3.5 py-1.5 font-bold text-white">
            <PhoneCall className="h-3.5 w-3.5" /> Call 108
          </a>
          <a href="tel:112" className="inline-flex items-center gap-1 rounded-full border border-red-400 bg-white px-3.5 py-1.5 font-bold text-red-700">
            112
          </a>
        </div>
      </div>

      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold text-[#0B1F3A]">Nearby Hospitals — Mangaluru</h1>
          <p className="mt-1 text-sm text-slate-600">{geoMsg}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter Mangaluru hospital..."
            className="rounded-full border border-slate-300 px-4 py-2 text-sm"
          />
          <button
            type="button"
            onClick={detectLocation}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white"
          >
            <Navigation className="h-3.5 w-3.5" /> Use My Location
          </button>
        </div>
      </div>

      {data && !data.configured && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Google Places API (New) Fallback Active:</strong> {data.fallbackNotice}
        </div>
      )}
      {data?.configured && data.attribution && (
        <p className="mb-4 text-xs text-slate-500">{data.attribution}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Hospital List */}
        <div className="space-y-4 lg:col-span-7">
          {isLoading ? (
            <SkeletonCard lines={4} />
          ) : (
            ((data?.configured ? data.hospitals : data?.officialDirectory || data?.hospitals) || []).map((h) => (
              <div
                key={h.name}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#0F4C81]" />
                    <h2 className="font-bold text-[#0B1F3A]">{h.name}</h2>
                  </div>
                  <p className="flex items-center gap-1 text-xs text-slate-600">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" /> {h.address}
                  </p>
                  {h.departments && h.departments.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {h.departments.slice(0, 4).map((dept) => (
                        <span key={dept} className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                          {dept}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {h.distanceKm !== null && (
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 font-semibold text-[#0F4C81]">
                        {h.distanceKm} km away
                      </span>
                    )}
                    {h.rating !== null && (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                        <Star className="h-3.5 w-3.5 fill-amber-400" /> {h.rating} ({h.reviewCount})
                      </span>
                    )}
                    {h.source === 'official_hospital_directory' ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        {h.sourceName || 'Official Hospital Directory'}
                      </span>
                    ) : h.source === 'unverified_reference_fallback' ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                        Reference entry (Google API unconfigured)
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  <a
                    href={h.directionsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-[#0B1324] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    <Navigation className="h-3 w-3" /> Directions
                  </a>
                  {h.phone && (
                    <a
                      href={`tel:${h.phone}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <Phone className="h-3 w-3" /> Call
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(h)}
                    className="cursor-pointer rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    Center on Map
                  </button>
                  {h.website && (
                    <a href={h.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-[#0F4C81] hover:underline">
                      Website <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Interactive Map Display */}
        <div className="lg:col-span-5">
          <div className="sticky top-28 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-xs font-bold text-[#0B1F3A]">
                {selected ? selected.name : 'Mangaluru Healthcare Map'}
              </p>
              <p className="text-[11px] text-slate-500">
                Coordinates: {mapLat.toFixed(4)}, {mapLng.toFixed(4)}
              </p>
            </div>
            <iframe
              title="Mangaluru Hospitals Map"
              className="h-[380px] w-full border-0"
              loading="lazy"
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${mapLng - 0.04}%2C${mapLat - 0.03}%2C${mapLng + 0.04}%2C${mapLat + 0.03}&layer=mapnik&marker=${mapLat}%2C${mapLng}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
