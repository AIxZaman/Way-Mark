import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import type { PlaceSelection } from '../lib/types';

interface PlaceAutocompleteInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: PlaceSelection | null;
  onChange: (place: PlaceSelection | null) => void;
  biasLat: number;
  biasLng: number;
  dotColor: string;
  allowCurrentLocation?: boolean;
  onUseCurrentLocation?: () => void;
  onPickOnMap?: () => void;
  locating?: boolean;
}

export function PlaceAutocompleteInput({
  id,
  label,
  placeholder,
  value,
  onChange,
  biasLat,
  biasLng,
  dotColor,
  allowCurrentLocation = false,
  onUseCurrentLocation,
  onPickOnMap,
  locating = false,
}: PlaceAutocompleteInputProps) {
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement>(null);

  const [queryText, setQueryText] = useState(value?.name ?? '');
  const [focused, setFocused] = useState(false);
  const [fetchingPlace, setFetchingPlace] = useState(false);

  useEffect(() => {
    setQueryText(value?.name ?? '');
  }, [value?.name]);

  const shouldSearch = focused && queryText.trim() !== (value?.name ?? '').trim();
  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(queryText, biasLat, biasLng, shouldSearch);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const pred = suggestion.placePrediction;
      setFetchingPlace(true);
      setFocused(false);
      try {
        const place = pred.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        const loc = place.location;
        if (loc) {
          const lat = typeof loc.lat === 'function' ? loc.lat() : (loc.lat as unknown as number);
          const lng = typeof loc.lng === 'function' ? loc.lng() : (loc.lng as unknown as number);
          const displayName =
            place.displayName || pred.mainText?.text || pred.text.text;
          setQueryText(displayName);
          onChange({
            name: displayName,
            address: place.formattedAddress || pred.text.text,
            location: { lat, lng },
            placeId: pred.placeId,
          });
        }
        resetSession();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Place details fetch failed:', err);
      } finally {
        setFetchingPlace(false);
      }
    },
    [placesLib, onChange, resetSession]
  );

  const showDropdown =
    focused &&
    (shouldSearch || allowCurrentLocation || Boolean(onPickOnMap)) &&
    (suggestions.length > 0 ||
      isLoading ||
      Boolean(error) ||
      ((allowCurrentLocation || Boolean(onPickOnMap)) && queryText.trim().length < 2));

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div
        className={`flex items-center gap-2.5 h-11 px-3 rounded-xl border transition-colors ${
          focused
            ? 'border-[#1570D1] bg-white dark:bg-slate-800 ring-2 ring-[#1570D1]/20'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: dotColor }}
          aria-hidden="true"
        />
        <input
          id={id}
          type="text"
          autoComplete="off"
          value={queryText}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (e.target.value.trim() === '') {
              onChange(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && suggestions.length > 0) {
              e.preventDefault();
              void handleSelectSuggestion(suggestions[0]);
            }
          }}
          className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
        />
        {queryText ? (
          <button
            type="button"
            onClick={() => {
              setQueryText('');
              onChange(null);
              resetSession();
            }}
            aria-label={`Clear ${label}`}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
        )}
      </div>

      {fetchingPlace && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 pl-1">Resolving location…</p>
      )}

      {showDropdown && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden max-h-60 overflow-y-auto panel-scroll">
          {allowCurrentLocation && onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                setFocused(false);
                onUseCurrentLocation();
              }}
              className="w-full px-3.5 py-3 flex items-center gap-2.5 text-left text-sm text-[#1570D1] dark:text-sky-400 font-medium hover:bg-blue-50/70 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 cursor-pointer"
            >
              <LocateFixed className="w-4 h-4 shrink-0" />
              <span>{locating ? 'Finding accurate GPS…' : 'Use my current location'}</span>
            </button>
          )}

          {onPickOnMap && (
            <button
              type="button"
              onClick={() => {
                setFocused(false);
                onPickOnMap();
              }}
              className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              <span>Choose exact pin on map</span>
            </button>
          )}

          {isLoading && (
            <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">Searching places…</div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 flex items-center justify-between gap-2">
              <span>Search unavailable.</span>
              <button
                type="button"
                onClick={retry}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <button
                key={pred.placeId || pred.text.text}
                type="button"
                onClick={() => void handleSelectSuggestion(suggestion)}
                className="w-full px-3.5 py-3 flex items-start gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer border-b border-slate-50 dark:border-slate-800/70 last:border-b-0"
              >
                <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {pred.mainText?.text || pred.text.text}
                  </div>
                  {pred.secondaryText?.text && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {pred.secondaryText.text}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
