"use client";

import * as React from "react";
import {
  Radio,
  Volume2,
  VolumeX,
  Bell,
  MapPin,
  Clock,
  CheckCircle2,
  RefreshCw,
  Navigation,
  Users,
  Sparkles,
  Waves,
  Car,
  Sun,
  Moon,
  Check,
  AlertTriangle,
  ShieldAlert,
  Crosshair,
  Activity,
} from "lucide-react";
import {
  AttendanceRecord,
  PoolVenue,
  SessionRollCall,
  SwimSession,
} from "@/types/database";
import {
  getSessionVenueCoordinates,
  deriveShortVenueName,
  DEFAULT_VENUE,
  type VenueLocation,
} from "@/lib/geo-fence";
import { parseLateInfo } from "@/lib/attendance-calculator";
import { updateAttendanceStatusAction } from "@/actions/attendance-actions";
import { cn, formatTime, getInitials } from "@/lib/utils";
import { SwimmerAvatar } from "@/components/swimmers/swimmer-avatar";
import { toast } from "sonner";
import confetti from "canvas-confetti";
import type {
  Map as LeafletMap,
  LayerGroup as LeafletLayerGroup,
  Circle as LeafletCircle,
  Marker as LeafletMarker,
} from "leaflet";

export type RingtonePreset = "aquatic_chime" | "stadium_bell" | "sonar_ping";

interface LiveArrivalAlert {
  id: string;
  swimmerId: string;
  swimmerName: string;
  status: "present" | "late";
  arrivalOrder: number;
  timeLabel: string;
  distanceMeters?: number | null;
  method?: string | null;
}

interface LiveAttendanceRadarPanelProps {
  initialSession: SwimSession | null;
  allSessions: SwimSession[];
  initialAttendance: AttendanceRecord[];
  initialRollCalls: SessionRollCall[];
  savedVenues?: PoolVenue[];
}

/**
 * Computes deterministic, non-overlapping (lat, lng) coordinates around the pool center
 * for each swimmer based on their actual GPS check-in distance (or pool deck radius).
 */
function computeSwimmerMapCoordinates(params: {
  venueLat: number;
  venueLng: number;
  venueRadiusMeters: number;
  distanceMeters?: number | null;
  index: number;
  isEnRoute?: boolean;
}): { lat: number; lng: number; displayDistMeters: number } {
  const { venueLat, venueLng, venueRadiusMeters, distanceMeters, index, isEnRoute } =
    params;

  // Golden angle in radians (~137.508 deg) so consecutive swimmers spread evenly around the pool compass
  const goldenAngleRad = ((index * 137.508 + 25) * Math.PI) / 180;

  let rMeters: number;
  if (isEnRoute) {
    // En-route roll-call swimmers appear just outside the geofence perimeter ring
    rMeters = Math.max(venueRadiusMeters * 1.15, 110) + (index % 3) * 14;
  } else if (typeof distanceMeters === "number" && Number.isFinite(distanceMeters) && distanceMeters >= 0) {
    // Clamp actual GPS distance so pin stays visibly distinct from the center pool icon
    rMeters = Math.max(14, Math.min(distanceMeters, venueRadiusMeters * 0.92));
  } else {
    // Coach-marked or bulk present without GPS distance: place neatly on the inner pool deck (18m..45m)
    rMeters = Math.min(venueRadiusMeters * 0.65, 18 + (index % 5) * 7);
  }

  // Convert polar meter offset (rMeters, goldenAngleRad) to latitude/longitude delta
  const dLat = (rMeters * Math.cos(goldenAngleRad)) / 111_320;
  const cosLat = Math.max(0.2, Math.cos((venueLat * Math.PI) / 180));
  const dLng = (rMeters * Math.sin(goldenAngleRad)) / (111_320 * cosLat);

  return {
    lat: Number((venueLat + dLat).toFixed(6)),
    lng: Number((venueLng + dLng).toFixed(6)),
    displayDistMeters: Math.round(distanceMeters ?? rMeters),
  };
}

function formatArrivalClock(isoStr?: string | null): string {
  if (!isoStr) return "Just now";
  try {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return "Today";
    return dt.toLocaleTimeString("en-US", {
      timeZone: "Asia/Colombo",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
  } catch {
    return "Today";
  }
}

function formatRelativeAgo(isoStr?: string | null): string {
  if (!isoStr) return "Live";
  try {
    const diffSec = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 1000));
    if (diffSec < 15) return "Just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    return `${diffHr}h ${diffMin % 60}m ago`;
  } catch {
    return "Today";
  }
}

const ROLLCALL_BADGES: Record<
  SessionRollCall["status"],
  { label: string; emoji: string; tone: string }
> = {
  on_my_way: {
    label: "On My Way",
    emoji: "🚗",
    tone: "bg-aqua/15 text-aqua border-aqua/35",
  },
  awake: {
    label: "Awake & Ready",
    emoji: "☀️",
    tone: "bg-seafoam/15 text-seafoam border-seafoam/35",
  },
  offering_ride: {
    label: "Offering Ride",
    emoji: "🛞",
    tone: "bg-emerald-400/15 text-emerald-300 border-emerald-400/35",
  },
  need_ride: {
    label: "Needs Ride",
    emoji: "🙋",
    tone: "bg-amber-400/15 text-amber-300 border-amber-400/35",
  },
  running_late: {
    label: "Running Late",
    emoji: "🏃",
    tone: "bg-coral/15 text-coral border-coral/35",
  },
};

export function LiveAttendanceRadarPanel({
  initialSession,
  allSessions: initialAllSessions,
  initialAttendance,
  initialRollCalls,
  savedVenues = [],
}: LiveAttendanceRadarPanelProps) {
  const [session, setSession] = React.useState<SwimSession | null>(initialSession);
  const [allSessions, setAllSessions] = React.useState<SwimSession[]>(initialAllSessions);
  const [attendance, setAttendance] = React.useState<AttendanceRecord[]>(initialAttendance);
  const [rollCalls, setRollCalls] = React.useState<SessionRollCall[]>(initialRollCalls);
  const [venue, setVenue] = React.useState<VenueLocation>(() =>
    initialSession ? getSessionVenueCoordinates(initialSession, savedVenues) : DEFAULT_VENUE
  );

  // Live Radar & Audio Ringtone Controls
  const [isLiveEnabled, setIsLiveEnabled] = React.useState(true);
  const [isRingtoneEnabled, setIsRingtoneEnabled] = React.useState(true);
  const [ringtonePreset, setRingtonePreset] = React.useState<RingtonePreset>("aquatic_chime");
  const [isVoiceEnabled, setIsVoiceEnabled] = React.useState(false);
  const [darkRadarTheme, setDarkRadarTheme] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<"arrived" | "en_route" | "waiting">("arrived");
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [lastSyncedClock, setLastSyncedClock] = React.useState<string>("Live");
  const [latestAlert, setLatestAlert] = React.useState<LiveArrivalAlert | null>(null);
  const [highlightedSwimmerId, setHighlightedSwimmerId] = React.useState<string | null>(null);
  const [markingSwimmerId, setMarkingSwimmerId] = React.useState<string | null>(null);

  // AudioContext singleton ref
  const audioCtxRef = React.useRef<AudioContext | null>(null);

  // Track known checked-in swimmer statuses for the active session so we detect new arrivals without false positives on initial load
  const knownStatusBySwimmerRef = React.useRef<Map<string, string>>(new Map());
  const trackedSessionIdRef = React.useRef<string | null>(initialSession?.id || null);

  // Leaflet Map Refs
  const mapContainerRef = React.useRef<HTMLDivElement>(null);
  const mapInstanceRef = React.useRef<LeafletMap | null>(null);
  const geofenceCircleRef = React.useRef<LeafletCircle | null>(null);
  const poolCenterMarkerRef = React.useRef<LeafletMarker | null>(null);
  const swimmerLayerGroupRef = React.useRef<LeafletLayerGroup | null>(null);
  const swimmerMarkersByIdRef = React.useRef<Map<string, LeafletMarker>>(new Map());

  // Initialize baseline known statuses whenever session switches
  React.useEffect(() => {
    const map = new Map<string, string>();
    for (const rec of initialAttendance) {
      map.set(rec.swimmer_id, rec.status);
    }
    knownStatusBySwimmerRef.current = map;
    trackedSessionIdRef.current = initialSession?.id || null;
  }, [initialSession?.id, initialAttendance]);

  /**
   * Synthesizes a multi-tone arrival ringtone via Web Audio API (zero external MP3 dependency).
   */
  const playArrivalRingtone = React.useCallback(
    (preset: RingtonePreset = ringtonePreset, swimmerName?: string, status?: "present" | "late") => {
      try {
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) return;

        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContextClass();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }

        const now = ctx.currentTime;

        const playNote = (
          freq: number,
          startOffset: number,
          duration: number,
          type: OscillatorType = "sine",
          peakGain = 0.24
        ) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now + startOffset);

          gain.gain.setValueAtTime(0.0001, now + startOffset);
          gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now + startOffset);
          osc.stop(now + startOffset + duration + 0.02);
        };

        if (preset === "aquatic_chime") {
          // Crystal aquatic major-9th arpeggio + high sonar shimmer
          playNote(523.25, 0.0, 0.35, "sine", 0.22); // C5
          playNote(659.25, 0.11, 0.38, "sine", 0.24); // E5
          playNote(783.99, 0.22, 0.42, "triangle", 0.25); // G5
          playNote(1046.5, 0.34, 0.65, "sine", 0.28); // C6
          playNote(1318.5, 0.46, 0.75, "sine", 0.18); // E6 shimmer
        } else if (preset === "stadium_bell") {
          // Triumphant 3-chime broadcast bell
          playNote(587.33, 0.0, 0.32, "triangle", 0.26); // D5
          playNote(880.0, 0.16, 0.35, "triangle", 0.26); // A5
          playNote(1174.66, 0.34, 0.8, "sine", 0.3); // D6
        } else {
          // Tactical double submarine sonar ping
          playNote(1396.91, 0.0, 0.28, "sine", 0.26); // F6
          playNote(698.46, 0.0, 0.35, "sine", 0.12); // F5 sub
          playNote(1396.91, 0.32, 0.55, "sine", 0.28); // F6 echo
        }

        // Optional Voice Announcement via Web Speech API
        if (isVoiceEnabled && swimmerName && "speechSynthesis" in window) {
          window.setTimeout(() => {
            try {
              const utterance = new SpeechSynthesisUtterance(
                status === "late"
                  ? `${swimmerName} just checked in late at the pool.`
                  : `${swimmerName} has arrived at the pool!`
              );
              utterance.rate = 1.04;
              utterance.pitch = 1.05;
              window.speechSynthesis.speak(utterance);
            } catch {
              // ignore speech synthesis errors
            }
          }, 550);
        }
      } catch {
        // AudioContext blocked until user interaction
      }
    },
    [ringtonePreset, isVoiceEnabled]
  );

  // Ordered list of arrived swimmers (chronological: earliest arrival = #1 First Splash, newest highlighted)
  const arrivedRecords = React.useMemo(() => {
    const list = attendance.filter(
      (a) => a.status === "present" || a.status === "late"
    );
    return [...list].sort((a, b) => {
      const ta = a.marked_at ? new Date(a.marked_at).getTime() : 0;
      const tb = b.marked_at ? new Date(b.marked_at).getTime() : 0;
      return ta - tb;
    });
  }, [attendance]);

  // Display newest arrivals at top of the "Who Came & When" feed while keeping their #1..#N arrival rank
  const arrivedFeedNewestFirst = React.useMemo(() => {
    return arrivedRecords
      .map((rec, idx) => ({
        record: rec,
        arrivalOrder: idx + 1,
      }))
      .reverse();
  }, [arrivedRecords]);

  const waitingRecords = React.useMemo(
    () => attendance.filter((a) => a.status === "not_marked"),
    [attendance]
  );
  const excusedRecords = React.useMemo(
    () => attendance.filter((a) => a.status === "excused"),
    [attendance]
  );
  const absentRecords = React.useMemo(
    () => attendance.filter((a) => a.status === "absent"),
    [attendance]
  );

  // Roll-calls from swimmers who have not yet checked in on deck
  const activeEnRouteRollCalls = React.useMemo(() => {
    const arrivedIds = new Set(arrivedRecords.map((r) => r.swimmer_id));
    return rollCalls.filter((rc) => !arrivedIds.has(rc.swimmer_id));
  }, [rollCalls, arrivedRecords]);

  // Poll /api/live-attendance without refreshing the browser
  const fetchLiveRadarState = React.useCallback(
    async (targetSessionId?: string | null, isSessionSwitch = false) => {
      const sid = targetSessionId ?? session?.id;
      setIsSyncing(true);
      try {
        const query = sid ? `?sessionId=${encodeURIComponent(sid)}` : "";
        const res = await fetch(`/api/live-attendance${query}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          success?: boolean;
          session?: SwimSession | null;
          allSessions?: SwimSession[];
          venue?: VenueLocation;
          attendance?: AttendanceRecord[];
          rollCalls?: SessionRollCall[];
          colomboTimeStr?: string;
        };
        if (!data.success) return;

        const nextSession = data.session || null;
        const nextAttendance = data.attendance || [];
        const nextRollCalls = data.rollCalls || [];
        const nextVenue = data.venue || DEFAULT_VENUE;

        const sessionChanged =
          isSessionSwitch ||
          (nextSession?.id && nextSession.id !== trackedSessionIdRef.current);

        if (sessionChanged) {
          const freshMap = new Map<string, string>();
          for (const rec of nextAttendance) {
            freshMap.set(rec.swimmer_id, rec.status);
          }
          knownStatusBySwimmerRef.current = freshMap;
          trackedSessionIdRef.current = nextSession?.id || null;
        } else {
          // Detect newly arrived swimmers (status transitioned into 'present' or 'late')
          const newlyArrived: AttendanceRecord[] = [];
          for (const rec of nextAttendance) {
            const prevStatus = knownStatusBySwimmerRef.current.get(rec.swimmer_id);
            const isNowArrived = rec.status === "present" || rec.status === "late";
            const wasArrived = prevStatus === "present" || prevStatus === "late";
            if (isNowArrived && !wasArrived) {
              newlyArrived.push(rec);
            }
            knownStatusBySwimmerRef.current.set(rec.swimmer_id, rec.status);
          }

          if (newlyArrived.length > 0) {
            const latestRec = newlyArrived[newlyArrived.length - 1];
            const swimmerName =
              latestRec.swimmer?.nickname?.trim() ||
              latestRec.swimmer?.full_name ||
              "Swimmer";
            const totalArrivedNow = nextAttendance.filter(
              (a) => a.status === "present" || a.status === "late"
            ).length;

            if (isRingtoneEnabled) {
              playArrivalRingtone(
                ringtonePreset,
                swimmerName,
                latestRec.status as "present" | "late"
              );
            }

            const alertObj: LiveArrivalAlert = {
              id: `${latestRec.id}-${Date.now()}`,
              swimmerId: latestRec.swimmer_id,
              swimmerName,
              status: latestRec.status as "present" | "late",
              arrivalOrder: totalArrivedNow,
              timeLabel: formatArrivalClock(latestRec.marked_at),
              distanceMeters: latestRec.checkin_distance,
              method: latestRec.checkin_method,
            };
            setLatestAlert(alertObj);
            setHighlightedSwimmerId(latestRec.swimmer_id);
            setActiveTab("arrived");

            confetti({
              particleCount: 55,
              spread: 65,
              origin: { y: 0.75 },
            });

            toast.success(
              `🔔 ${swimmerName} just checked in ${latestRec.status.toUpperCase()} (#${totalArrivedNow} in pool)!`,
              { duration: 6000 }
            );
          }
        }

        setSession(nextSession);
        if (data.allSessions) setAllSessions(data.allSessions);
        setVenue(nextVenue);
        setAttendance(nextAttendance);
        setRollCalls(nextRollCalls);
        if (data.colomboTimeStr) setLastSyncedClock(data.colomboTimeStr);
      } catch {
        // Silent background retry on transient network blip
      } finally {
        setIsSyncing(false);
      }
    },
    [session?.id, isRingtoneEnabled, playArrivalRingtone, ringtonePreset]
  );

  // Automatic 4-second live polling loop when Live Monitor is turned ON
  React.useEffect(() => {
    if (!isLiveEnabled) return;
    const interval = window.setInterval(() => {
      fetchLiveRadarState();
    }, 4000);
    return () => window.clearInterval(interval);
  }, [isLiveEnabled, fetchLiveRadarState]);

  // Clear temporary arrival highlight after 8 seconds
  React.useEffect(() => {
    if (!highlightedSwimmerId) return;
    const timer = window.setTimeout(() => {
      setHighlightedSwimmerId(null);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [highlightedSwimmerId]);

  // Initialize Leaflet Map once on mount
  React.useEffect(() => {
    if (!mapContainerRef.current) return;
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    import("leaflet").then((L) => {
      if (!isMounted || !mapContainerRef.current) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [venue.latitude, venue.longitude],
        zoom: 17,
        zoomControl: false,
      });
      mapInstanceRef.current = map;

      L.control.zoom({ position: "bottomright" }).addTo(map);

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(map);

      // Geofence Zone Circle
      const circle = L.circle([venue.latitude, venue.longitude], {
        radius: venue.radiusMeters,
        color: "#22C7D8",
        weight: 2.5,
        fillColor: "#5BE6CD",
        fillOpacity: 0.16,
        dashArray: "6, 6",
      }).addTo(map);
      geofenceCircleRef.current = circle;

      // Center Pool Venue Marker
      const poolIcon = L.divIcon({
        className: "live-pool-center-icon !bg-transparent !border-0",
        html: `
          <div style="position: relative; width: 42px; height: 42px; display: flex; align-items: center; justify-content: center;">
            <div style="position: absolute; inset: 0; border-radius: 9999px; background: rgba(34, 199, 216, 0.32); animation: ping 2.4s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
            <div style="position: relative; width: 36px; height: 36px; border-radius: 9999px; background: linear-gradient(135deg, #071B2B, #0E2A42); border: 2.5px solid #22C7D8; box-shadow: 0 4px 14px rgba(0,0,0,0.55); display: flex; align-items: center; justify-content: center; font-size: 17px;">
              🏊
            </div>
          </div>
        `,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      });

      const poolMarker = L.marker([venue.latitude, venue.longitude], {
        icon: poolIcon,
      })
        .addTo(map)
        .bindPopup(
          `<div style="font-family: system-ui, sans-serif; font-size: 12px; line-height: 1.4;">
            <strong style="color: #071B2B;">🏊 ${venue.name}</strong><br/>
            <span style="color: #475569;">Geofence Zone: ${venue.radiusMeters}m radius</span>
          </div>`
        );
      poolCenterMarkerRef.current = poolMarker;

      const swimmerGroup = L.layerGroup().addTo(map);
      swimmerLayerGroupRef.current = swimmerGroup;

      setTimeout(() => {
        if (isMounted && mapInstanceRef.current) {
          mapInstanceRef.current.invalidateSize();
        }
      }, 150);

      if (typeof ResizeObserver !== "undefined" && mapContainerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          if (isMounted && mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
          }
        });
        resizeObserver.observe(mapContainerRef.current);
      }
    });

    return () => {
      isMounted = false;
      if (resizeObserver) resizeObserver.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-center map & geofence circle when venue changes
  React.useEffect(() => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.flyTo([venue.latitude, venue.longitude], 17, {
      duration: 0.7,
    });
    if (geofenceCircleRef.current) {
      geofenceCircleRef.current.setLatLng([venue.latitude, venue.longitude]);
      geofenceCircleRef.current.setRadius(venue.radiusMeters);
    }
    if (poolCenterMarkerRef.current) {
      poolCenterMarkerRef.current.setLatLng([venue.latitude, venue.longitude]);
      poolCenterMarkerRef.current.setPopupContent(
        `<div style="font-family: system-ui, sans-serif; font-size: 12px; line-height: 1.4;">
          <strong style="color: #071B2B;">🏊 ${venue.name}</strong><br/>
          <span style="color: #475569;">Geofence Zone: ${venue.radiusMeters}m radius</span>
        </div>`
      );
    }
  }, [venue.latitude, venue.longitude, venue.radiusMeters, venue.name]);

  // Synchronize Swimmer Arrival Pins & En-Route Pins on the Leaflet Map whenever attendance or roll-calls update
  React.useEffect(() => {
    if (!mapInstanceRef.current || !swimmerLayerGroupRef.current) return;

    import("leaflet").then((L) => {
      const group = swimmerLayerGroupRef.current;
      if (!group) return;
      group.clearLayers();
      swimmerMarkersByIdRef.current.clear();

      // 1. Render Checked-In Swimmers Inside Pool Geofence
      arrivedRecords.forEach((rec, idx) => {
        const arrivalOrder = idx + 1;
        const swimmerName =
          rec.swimmer?.nickname?.trim() ||
          rec.swimmer?.full_name.split(" ")[0] ||
          "Swimmer";
        const fullName = rec.swimmer?.full_name || swimmerName;
        const initials = getInitials(fullName);
        const isLate = rec.status === "late";
        const isJustArrived = highlightedSwimmerId === rec.swimmer_id;
        const pos = computeSwimmerMapCoordinates({
          venueLat: venue.latitude,
          venueLng: venue.longitude,
          venueRadiusMeters: venue.radiusMeters,
          distanceMeters: rec.checkin_distance,
          index: idx,
        });

        const ringColor = isLate ? "#FBBF24" : "#5BE6CD";
        const bgGradient = isLate
          ? "linear-gradient(135deg, #F59E0B, #D97706)"
          : "linear-gradient(135deg, #22C7D8, #5BE6CD)";
        const textColor = "#071B2B";
        const safeAvatarUrl = rec.swimmer?.avatar_url
          ? rec.swimmer.avatar_url.replace(/"/g, "&quot;")
          : null;

        const icon = L.divIcon({
          className: "live-swimmer-arrival-pin !bg-transparent !border-0",
          html: `
            <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%);">
              ${
                isJustArrived
                  ? `<div style="position: absolute; width: 48px; height: 48px; top: -6px; border-radius: 9999px; background: ${ringColor}; opacity: 0.45; animation: ping 1.2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>`
                  : ""
              }
              <div style="position: relative; width: 34px; height: 34px; border-radius: 9999px; background: ${bgGradient}; border: 2.5px solid #071B2B; box-shadow: 0 4px 12px rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 11px; color: ${textColor}; font-family: system-ui, sans-serif;">
                ${
                  safeAvatarUrl
                    ? `<img src="${safeAvatarUrl}" alt="" style="width: 100%; height: 100%; object-fit: cover; border-radius: 9999px;" />`
                    : initials
                }
                <span style="position: absolute; -top: 5px; -right: 6px; top: -5px; right: -6px; background: #071B2B; color: ${ringColor}; border: 1.5px solid ${ringColor}; border-radius: 9999px; padding: 0 4px; font-size: 9px; font-weight: 900; line-height: 13px;">
                  #${arrivalOrder}
                </span>
              </div>
              <div style="margin-top: 2px; background: rgba(7, 27, 43, 0.92); color: #F8FAFC; border: 1px solid ${ringColor}; border-radius: 6px; padding: 1px 5px; font-size: 9px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.4);">
                ${swimmerName}
              </div>
            </div>
          `,
          iconSize: [1, 1],
          iconAnchor: [0, 0],
        });

        const timeLabel = formatArrivalClock(rec.marked_at);
        const methodLabel =
          rec.checkin_method === "geofence_self"
            ? `📡 Live GPS Verified (${pos.displayDistMeters}m from pool)`
            : "👑 Coach / Deck Register";

        const marker = L.marker([pos.lat, pos.lng], { icon })
          .addTo(group)
          .bindPopup(
            `<div style="font-family: system-ui, sans-serif; font-size: 12px; line-height: 1.45; min-width: 170px;">
              <div style="font-weight: 800; color: #071B2B; font-size: 13px;">
                #${arrivalOrder} ${fullName}
              </div>
              <div style="margin-top: 2px; font-weight: 700; color: ${
                isLate ? "#D97706" : "#0D9488"
              };">
                ${isLate ? "⏰ LATE ARRIVAL" : "✅ PRESENT (ON TIME)"}
              </div>
              <div style="margin-top: 3px; color: #334155; font-size: 11px;">
                🕒 Arrived: <strong>${timeLabel}</strong><br/>
                ${methodLabel}
              </div>
              ${
                rec.notes
                  ? `<div style="margin-top: 4px; padding-top: 4px; border-top: 1px solid #E2E8F0; color: #64748B; font-style: italic; font-size: 11px;">"${rec.notes}"</div>`
                  : ""
              }
            </div>`
          );

        swimmerMarkersByIdRef.current.set(rec.swimmer_id, marker);

        if (isJustArrived && mapInstanceRef.current) {
          mapInstanceRef.current.flyTo([pos.lat, pos.lng], 18, { duration: 0.65 });
          marker.openPopup();
        }
      });

      // 2. Render En-Route Pre-Swim Roll-Call Swimmers on Outer Ring
      activeEnRouteRollCalls.forEach((rc, idx) => {
        const badge = ROLLCALL_BADGES[rc.status] || ROLLCALL_BADGES.on_my_way;
        const pos = computeSwimmerMapCoordinates({
          venueLat: venue.latitude,
          venueLng: venue.longitude,
          venueRadiusMeters: venue.radiusMeters,
          index: idx + 10,
          isEnRoute: true,
        });

        const icon = L.divIcon({
          className: "live-swimmer-enroute-pin !bg-transparent !border-0",
          html: `
            <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); opacity: 0.92;">
              <div style="width: 30px; height: 30px; border-radius: 9999px; background: #0E2A42; border: 2px dashed #22C7D8; box-shadow: 0 3px 10px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; font-size: 14px;">
                ${badge.emoji}
              </div>
              <div style="margin-top: 2px; background: rgba(7, 27, 43, 0.88); color: #22C7D8; border: 1px solid rgba(34,199,216,0.45); border-radius: 6px; padding: 1px 5px; font-size: 9px; font-weight: 700; white-space: nowrap;">
                ${rc.swimmer_name.split(" ")[0]} • ${badge.label}
              </div>
            </div>
          `,
          iconSize: [1, 1],
          iconAnchor: [0, 0],
        });

        const marker = L.marker([pos.lat, pos.lng], { icon })
          .addTo(group)
          .bindPopup(
            `<div style="font-family: system-ui, sans-serif; font-size: 12px; line-height: 1.4;">
              <strong style="color: #071B2B;">${badge.emoji} ${rc.swimmer_name}</strong><br/>
              <span style="color: #0284C7; font-weight: 700;">Roll-Call: ${badge.label}</span>
              ${rc.note ? `<br/><span style="color: #64748B; font-style: italic;">"${rc.note}"</span>` : ""}
            </div>`
          );

        swimmerMarkersByIdRef.current.set(rc.swimmer_id, marker);
      });
    });
  }, [arrivedRecords, activeEnRouteRollCalls, venue, highlightedSwimmerId]);

  function focusSwimmerOnMap(swimmerId: string) {
    const marker = swimmerMarkersByIdRef.current.get(swimmerId);
    if (marker && mapInstanceRef.current) {
      const latLng = marker.getLatLng();
      mapInstanceRef.current.flyTo(latLng, 18, { duration: 0.55 });
      marker.openPopup();
    } else if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([venue.latitude, venue.longitude], 17, {
        duration: 0.5,
      });
    }
  }

  // Quick 1-tap Mark Present from the Live Dashboard Waiting Tab (triggers chime & pin live!)
  async function handleQuickMarkPresent(rec: AttendanceRecord) {
    if (!session || markingSwimmerId) return;
    setMarkingSwimmerId(rec.swimmer_id);
    try {
      const res = await updateAttendanceStatusAction(
        session.id,
        rec.swimmer_id,
        "present",
        "Marked present from Control Room Live Radar"
      );
      if (!res.success) {
        toast.error(res.error || "Could not mark swimmer present.");
        return;
      }
      await fetchLiveRadarState(session.id, false);
    } catch {
      toast.error("Failed to mark swimmer present.");
    } finally {
      setMarkingSwimmerId(null);
    }
  }

  const totalCount = attendance.length;
  const presentCount = attendance.filter((a) => a.status === "present").length;
  const lateCount = attendance.filter((a) => a.status === "late").length;
  const arrivedCount = presentCount + lateCount;

  return (
    <section
      id="live-attendance-radar"
      className="rounded-3xl border border-aqua/35 bg-gradient-to-br from-card via-card to-ocean-950/70 shadow-2xl overflow-hidden"
    >
      {/* Top Control Room Live Radar Header Bar */}
      <div className="p-4 sm:p-5 border-b border-border/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 bg-ocean-950/40">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={cn(
              "w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 relative",
              isLiveEnabled
                ? "bg-seafoam/15 border-seafoam/45 text-seafoam shadow-lg shadow-seafoam/10"
                : "bg-secondary border-border text-muted-foreground"
            )}
          >
            {isLiveEnabled && (
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-seafoam animate-ping" />
            )}
            <Radio className={cn("w-5 h-5", isLiveEnabled && "animate-pulse")} />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                Live Poolside Arrival Radar &amp; Map
              </h2>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border",
                  isLiveEnabled
                    ? "bg-seafoam/20 text-seafoam border-seafoam/40"
                    : "bg-secondary text-muted-foreground border-border"
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    isLiveEnabled ? "bg-seafoam animate-pulse" : "bg-muted-foreground"
                  )}
                />
                <span>{isLiveEnabled ? "LIVE • Zero-Refresh" : "Monitor Paused"}</span>
              </span>
              <span className="text-[10px] font-mono text-muted-foreground hidden sm:inline">
                Synced: {lastSyncedClock}
              </span>
            </div>

            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {session
                ? `${session.title} (${session.date} • ${formatTime(session.start_time)}) — ${venue.name}`
                : "Select a swimming session to monitor live GPS arrivals & audio alerts"}
            </p>
          </div>
        </div>

        {/* Interactive Controls: Session Picker, Live Switch, Ringtone Switch, Chime Preset & Test Bell */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Session Switcher */}
          {allSessions.length > 0 && (
            <select
              aria-label="Select session for live radar"
              value={session?.id || ""}
              onChange={(e) => {
                const nextId = e.target.value;
                fetchLiveRadarState(nextId, true);
              }}
              className="px-3 py-1.5 rounded-xl border border-border bg-secondary/70 text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-aqua max-w-[230px] truncate"
            >
              {allSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.date} — {s.title}
                </option>
              ))}
            </select>
          )}

          {/* Live Auto-Sync Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !isLiveEnabled;
              setIsLiveEnabled(next);
              if (next) {
                fetchLiveRadarState();
                toast.success("Live Poolside Radar turned ON (auto-updating without refresh).");
              } else {
                toast.info("Live Radar paused.");
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all active:scale-95",
              isLiveEnabled
                ? "bg-seafoam/20 border-seafoam/45 text-seafoam hover:bg-seafoam/30"
                : "bg-secondary/60 border-border text-muted-foreground hover:text-foreground"
            )}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{isLiveEnabled ? "Live ON" : "Turn On Live"}</span>
          </button>

          {/* Ringtone Audio Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !isRingtoneEnabled;
              setIsRingtoneEnabled(next);
              if (next) {
                playArrivalRingtone(ringtonePreset);
                toast.success("Arrival Ringtone turned ON 🔔 — you'll hear a chime whenever a swimmer checks in!");
              } else {
                toast.info("Arrival Ringtone muted.");
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all active:scale-95",
              isRingtoneEnabled
                ? "bg-aqua/20 border-aqua/45 text-aqua hover:bg-aqua/30"
                : "bg-secondary/60 border-border text-muted-foreground hover:text-foreground"
            )}
            title="Play ringtone chime in browser whenever a swimmer checks in"
          >
            {isRingtoneEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>{isRingtoneEnabled ? "Ringtone ON" : "Muted"}</span>
          </button>

          {/* Ringtone Style Selector */}
          <select
            aria-label="Select arrival ringtone sound"
            value={ringtonePreset}
            onChange={(e) => {
              const nextPreset = e.target.value as RingtonePreset;
              setRingtonePreset(nextPreset);
              playArrivalRingtone(nextPreset);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-border bg-secondary/60 text-foreground text-[11px] font-bold focus:outline-none focus:ring-1 focus:ring-aqua"
          >
            <option value="aquatic_chime">🎵 Aquatic Chime</option>
            <option value="stadium_bell">🔔 Stadium Bell</option>
            <option value="sonar_ping">📡 Sonar Ping</option>
          </select>

          {/* Voice Name Announcer Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !isVoiceEnabled;
              setIsVoiceEnabled(next);
              toast.info(
                next
                  ? "Voice announcer enabled — browser will speak arriving swimmer names!"
                  : "Voice announcer turned off."
              );
            }}
            className={cn(
              "px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors",
              isVoiceEnabled
                ? "bg-amber-400/20 border-amber-400/45 text-amber-300"
                : "bg-secondary/50 border-border text-muted-foreground hover:text-foreground"
            )}
            title="Announce arriving swimmer's name out loud after ringtone"
          >
            🗣️ Voice {isVoiceEnabled ? "ON" : "OFF"}
          </button>

          {/* Test Ringtone Button */}
          <button
            type="button"
            onClick={() => {
              playArrivalRingtone(ringtonePreset, "Squad Swimmer", "present");
              toast.success("Playing arrival ringtone preview 🔔");
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-aqua/35 bg-aqua/10 hover:bg-aqua/20 text-aqua text-[11px] font-bold transition-all active:scale-95"
            title="Test arrival ringtone sound"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Test 🔔</span>
          </button>

          {/* Manual Instant Sync Button */}
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => fetchLiveRadarState()}
            className="p-1.5 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            title="Sync now"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isSyncing && "animate-spin text-aqua")} />
          </button>
        </div>
      </div>

      {/* Real-Time New Arrival Pop-Up Banner (Appears whenever someone checks in live!) */}
      {latestAlert && (
        <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-seafoam/25 via-aqua/20 to-ocean-900 border-b border-seafoam/40 flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-seafoam text-ocean-950 font-black text-xs flex items-center justify-center shrink-0 shadow-md">
              #{latestAlert.arrivalOrder}
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-foreground flex flex-wrap items-center gap-2">
                <span>🔔 NEW ARRIVAL: {latestAlert.swimmerName}</span>
                <span
                  className={cn(
                    "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border",
                    latestAlert.status === "present"
                      ? "bg-seafoam/25 text-seafoam border-seafoam/40"
                      : "bg-amber-400/25 text-amber-300 border-amber-400/40"
                  )}
                >
                  {latestAlert.status === "present" ? "Present • On-Time" : "Late Arrival"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Checked in at <strong className="text-foreground">{latestAlert.timeLabel}</strong>
                {typeof latestAlert.distanceMeters === "number"
                  ? ` • 📡 ${Math.round(latestAlert.distanceMeters)}m from pool center`
                  : " • Verified on squad deck"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => focusSwimmerOnMap(latestAlert.swimmerId)}
              className="px-3 py-1 rounded-xl bg-aqua text-ocean-950 font-extrabold text-[11px] shadow-sm hover:bg-aqua-hover transition-all"
            >
              Locate on Map
            </button>
            <button
              type="button"
              onClick={() => setLatestAlert(null)}
              className="text-xs text-muted-foreground hover:text-foreground px-2 py-1"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Split View: Interactive Live Pool Map (Left 7 cols) + Live "Who Came & When" Feed (Right 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT: Interactive Live Pool Geofence Map UI */}
        <div className="lg:col-span-7 relative min-h-[370px] sm:min-h-[440px] bg-ocean-950 border-b lg:border-b-0 lg:border-r border-border/80 flex flex-col">
          {/* Floating Top-Left Map HUD Overlay */}
          <div className="absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-2 pointer-events-auto">
            <div className="px-3 py-1.5 rounded-2xl bg-ocean-950/90 backdrop-blur-md border border-aqua/35 text-white shadow-xl flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-aqua shrink-0" />
              <div className="text-[11px]">
                <span className="font-extrabold">{deriveShortVenueName(venue.name)}</span>
                <span className="text-aqua font-mono ml-1.5">({venue.radiusMeters}m zone)</span>
              </div>
            </div>

            <div className="px-2.5 py-1.5 rounded-2xl bg-ocean-950/90 backdrop-blur-md border border-border/80 text-[10px] font-bold text-slate-200 shadow-lg flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-seafoam" />
                <span>On-Time ({presentCount})</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>Late ({lateCount})</span>
              </span>
              {activeEnRouteRollCalls.length > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-aqua animate-pulse" />
                  <span>En Route ({activeEnRouteRollCalls.length})</span>
                </span>
              )}
            </div>
          </div>

          {/* Floating Top-Right Map Theme & Re-Center Buttons */}
          <div className="absolute top-3 right-3 z-[400] flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => setDarkRadarTheme((v) => !v)}
              className="px-2.5 py-1.5 rounded-xl bg-ocean-950/90 backdrop-blur-md border border-border/80 text-white hover:border-aqua/50 text-[10px] font-bold flex items-center gap-1 shadow-lg transition-colors"
              title="Toggle Dark Tactical Radar vs Daylight Map"
            >
              {darkRadarTheme ? (
                <>
                  <Sun className="w-3 h-3 text-amber-300" />
                  <span>Day Map</span>
                </>
              ) : (
                <>
                  <Moon className="w-3 h-3 text-aqua" />
                  <span>Radar Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (mapInstanceRef.current) {
                  mapInstanceRef.current.flyTo([venue.latitude, venue.longitude], 17, {
                    duration: 0.5,
                  });
                }
              }}
              className="p-1.5 rounded-xl bg-ocean-950/90 backdrop-blur-md border border-border/80 text-aqua hover:border-aqua/50 shadow-lg transition-colors"
              title="Center on Pool Geofence"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Leaflet Map Canvas */}
          <div
            ref={mapContainerRef}
            className={cn(
              "w-full flex-1 min-h-[370px] sm:min-h-[440px] z-10 transition-all duration-300",
              darkRadarTheme &&
                "[&_.leaflet-tile-pane]:brightness-[0.68] [&_.leaflet-tile-pane]:contrast-[1.18] [&_.leaflet-tile-pane]:hue-rotate-[165deg] [&_.leaflet-tile-pane]:saturate-[1.35]"
            )}
          />

          {/* Subtle Bottom Map Status Strip */}
          <div className="px-4 py-2 bg-ocean-950/90 border-t border-border/60 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2 z-20">
            <span className="flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-aqua" />
              <span>
                Tap any swimmer pin on the map or row on the right to inspect exact arrival time &amp; GPS distance.
              </span>
            </span>
            <span className="font-mono text-[10px] text-aqua">
              {venue.latitude.toFixed(4)}°N, {venue.longitude.toFixed(4)}°E
            </span>
          </div>
        </div>

        {/* RIGHT: Live "Who Came & When" Arrival Feed & Roster Status */}
        <div className="lg:col-span-5 flex flex-col bg-card/95">
          {/* Live Summary Counters Strip */}
          <div className="p-3.5 sm:p-4 border-b border-border/80 grid grid-cols-4 gap-2 text-center bg-secondary/20">
            <div className="p-2 rounded-2xl bg-seafoam/10 border border-seafoam/30">
              <div className="text-lg font-black text-seafoam font-mono">
                {arrivedCount}/{totalCount}
              </div>
              <div className="text-[10px] font-bold text-muted-foreground">Arrived</div>
            </div>

            <div className="p-2 rounded-2xl bg-aqua/10 border border-aqua/30">
              <div className="text-lg font-black text-aqua font-mono">{presentCount}</div>
              <div className="text-[10px] font-bold text-muted-foreground">On-Time</div>
            </div>

            <div className="p-2 rounded-2xl bg-amber-400/10 border border-amber-400/30">
              <div className="text-lg font-black text-amber-400 font-mono">{lateCount}</div>
              <div className="text-[10px] font-bold text-muted-foreground">Late</div>
            </div>

            <div className="p-2 rounded-2xl bg-secondary/60 border border-border">
              <div className="text-lg font-black text-foreground font-mono">
                {waitingRecords.length}
              </div>
              <div className="text-[10px] font-bold text-muted-foreground">Waiting</div>
            </div>
          </div>

          {/* Feed Mode Filter Tabs */}
          <div className="px-4 pt-3 pb-2 border-b border-border/70 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("arrived")}
              className={cn(
                "flex-1 py-1.5 px-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5",
                activeTab === "arrived"
                  ? "bg-aqua text-ocean-950 shadow-sm"
                  : "bg-secondary/50 text-muted-foreground hover:text-foreground"
              )}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Who Came ({arrivedCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("en_route")}
              className={cn(
                "flex-1 py-1.5 px-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5",
                activeTab === "en_route"
                  ? "bg-aqua text-ocean-950 shadow-sm"
                  : "bg-secondary/50 text-muted-foreground hover:text-foreground"
              )}
            >
              <Car className="w-3.5 h-3.5" />
              <span>En Route ({activeEnRouteRollCalls.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("waiting")}
              className={cn(
                "flex-1 py-1.5 px-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5",
                activeTab === "waiting"
                  ? "bg-aqua text-ocean-950 shadow-sm"
                  : "bg-secondary/50 text-muted-foreground hover:text-foreground"
              )}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Waiting ({waitingRecords.length})</span>
            </button>
          </div>

          {/* Scrollable Live Feed List */}
          <div className="flex-1 p-3.5 sm:p-4 space-y-2.5 max-h-[340px] overflow-y-auto">
            {activeTab === "arrived" && (
              <>
                {arrivedFeedNewestFirst.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2 rounded-2xl border border-dashed border-border/70 bg-secondary/15">
                    <Waves className="w-7 h-7 text-aqua mx-auto animate-pulse" />
                    <div className="text-xs font-extrabold text-foreground">
                      Waiting for First Swimmer Check-In...
                    </div>
                    <p className="text-[11px] text-muted-foreground max-w-xs mx-auto leading-relaxed">
                      Keep this dashboard open with <strong>Ringtone ON</strong>. As soon as a swimmer checks in at the pool via GPS (or is marked present), their pin &amp; arrival time will pop up here with a chime!
                    </p>
                  </div>
                ) : (
                  arrivedFeedNewestFirst.map(({ record, arrivalOrder }) => {
                    const swimmer = record.swimmer;
                    const displayName = swimmer?.full_name || "Squad Swimmer";
                    const nickname = swimmer?.nickname;
                    const isLate = record.status === "late";
                    const lateInfo = isLate ? parseLateInfo(record.notes) : null;
                    const isHighlighted = highlightedSwimmerId === record.swimmer_id;
                    const clockLabel = formatArrivalClock(record.marked_at);
                    const relativeLabel = formatRelativeAgo(record.marked_at);

                    return (
                      <button
                        key={record.id}
                        type="button"
                        onClick={() => focusSwimmerOnMap(record.swimmer_id)}
                        className={cn(
                          "w-full p-3 rounded-2xl border text-left transition-all flex items-center justify-between gap-2.5",
                          isHighlighted
                            ? "bg-seafoam/20 border-seafoam ring-2 ring-seafoam/50 shadow-lg"
                            : isLate
                            ? "bg-amber-400/5 border-amber-400/25 hover:border-amber-400/50"
                            : "bg-secondary/25 border-border/70 hover:border-aqua/45"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {/* Arrival Rank Badge (#1 First Splash, #2, etc.) */}
                          <div
                            className={cn(
                              "w-8 h-8 rounded-xl font-black text-[11px] flex flex-col items-center justify-center shrink-0 border",
                              arrivalOrder === 1
                                ? "bg-amber-400 text-ocean-950 border-amber-300 shadow-sm"
                                : isLate
                                ? "bg-amber-400/20 text-amber-300 border-amber-400/40"
                                : "bg-seafoam/20 text-seafoam border-seafoam/40"
                            )}
                          >
                            <span>#{arrivalOrder}</span>
                          </div>

                          <SwimmerAvatar
                            name={displayName}
                            nickname={nickname}
                            avatarUrl={swimmer?.avatar_url}
                            avatarColor={swimmer?.avatar_color}
                            size="sm"
                          />

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-extrabold text-foreground truncate">
                                {displayName}
                              </span>
                              {nickname && (
                                <span className="text-[10px] text-aqua font-bold">
                                  &ldquo;{nickname}&rdquo;
                                </span>
                              )}
                              {arrivalOrder === 1 && (
                                <span className="px-1.5 py-0.2 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[9px] font-black">
                                  ⚡ 1st in Pool
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                              <span className="inline-flex items-center gap-1 font-mono text-foreground/90 font-semibold">
                                <Clock className="w-3 h-3 text-aqua" />
                                <span>{clockLabel}</span>
                              </span>
                              <span>({relativeLabel})</span>
                              {record.checkin_method === "geofence_self" ? (
                                <span className="text-aqua font-bold">
                                  📡 GPS{" "}
                                  {typeof record.checkin_distance === "number"
                                    ? `${Math.round(record.checkin_distance)}m`
                                    : "Verified"}
                                </span>
                              ) : (
                                <span>👑 Coach Deck</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border",
                              isLate
                                ? "bg-amber-400/20 text-amber-300 border-amber-400/40"
                                : "bg-seafoam/20 text-seafoam border-seafoam/40"
                            )}
                          >
                            {isLate
                              ? lateInfo && lateInfo.minutesLate > 0
                                ? `LATE +${lateInfo.minutesLate}m`
                                : "LATE"
                              : "PRESENT"}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            )}

            {activeTab === "en_route" && (
              <>
                {activeEnRouteRollCalls.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-1.5 rounded-2xl border border-dashed border-border/70 bg-secondary/15">
                    <Car className="w-6 h-6 text-aqua mx-auto" />
                    <div className="text-xs font-bold text-foreground">
                      No Active En-Route Roll-Calls
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      When swimmers tap &ldquo;🚗 On My Way&rdquo;, &ldquo;☀️ Awake&rdquo;, or &ldquo;🛞 Offering Ride&rdquo; on their portal, they appear here and on the outer map ring in real time.
                    </p>
                  </div>
                ) : (
                  activeEnRouteRollCalls.map((rc) => {
                    const badge = ROLLCALL_BADGES[rc.status] || ROLLCALL_BADGES.on_my_way;
                    return (
                      <button
                        key={rc.id}
                        type="button"
                        onClick={() => focusSwimmerOnMap(rc.swimmer_id)}
                        className="w-full p-3 rounded-2xl border border-border/75 bg-secondary/25 hover:border-aqua/45 text-left flex items-center justify-between gap-3 transition-all"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-ocean-900 border border-aqua/30 flex items-center justify-center text-base shrink-0">
                            {badge.emoji}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-foreground truncate">
                              {rc.swimmer_name}
                            </div>
                            {rc.note && (
                              <p className="text-[11px] text-muted-foreground truncate italic">
                                &ldquo;{rc.note}&rdquo;
                              </p>
                            )}
                            <span className="text-[10px] font-mono text-muted-foreground">
                              Updated {formatRelativeAgo(rc.updated_at)}
                            </span>
                          </div>
                        </div>

                        <span
                          className={cn(
                            "px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0",
                            badge.tone
                          )}
                        >
                          {badge.label}
                        </span>
                      </button>
                    );
                  })
                )}
              </>
            )}

            {activeTab === "waiting" && (
              <>
                {waitingRecords.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-1.5 rounded-2xl border border-dashed border-border/70 bg-secondary/15">
                    <Sparkles className="w-6 h-6 text-seafoam mx-auto" />
                    <div className="text-xs font-bold text-foreground">
                      Everyone Accounted For!
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      All enrolled squad swimmers have been marked for this session.
                    </p>
                  </div>
                ) : (
                  waitingRecords.map((rec) => {
                    const swimmer = rec.swimmer;
                    const name = swimmer?.full_name || "Swimmer";
                    const rollCall = rollCalls.find((r) => r.swimmer_id === rec.swimmer_id);
                    const rcBadge = rollCall ? ROLLCALL_BADGES[rollCall.status] : null;

                    return (
                      <div
                        key={rec.id}
                        className="p-2.5 rounded-2xl border border-border/70 bg-secondary/20 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <SwimmerAvatar
                            name={name}
                            nickname={swimmer?.nickname}
                            avatarUrl={swimmer?.avatar_url}
                            avatarColor={swimmer?.avatar_color}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-foreground truncate">
                              {name}
                            </div>
                            {rcBadge ? (
                              <span className="text-[10px] text-aqua font-semibold">
                                {rcBadge.emoji} {rcBadge.label}
                              </span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">
                                Not checked in yet
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={markingSwimmerId === rec.swimmer_id}
                          onClick={() => handleQuickMarkPresent(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-seafoam/15 hover:bg-seafoam/25 border border-seafoam/40 text-seafoam text-[11px] font-extrabold transition-all active:scale-95 shrink-0 disabled:opacity-50"
                          title="Mark swimmer present now (triggers live map pin & ringtone)"
                        >
                          <Check className="w-3 h-3" />
                          <span>
                            {markingSwimmerId === rec.swimmer_id ? "Marking..." : "Mark Present"}
                          </span>
                        </button>
                      </div>
                    );
                  })
                )}

                {/* Excused & Absent Footer Summary inside Waiting tab */}
                {(excusedRecords.length > 0 || absentRecords.length > 0) && (
                  <div className="pt-2 border-t border-border/60 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                    {excusedRecords.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-400/10 border border-sky-400/30 text-sky-300 font-bold">
                        <ShieldAlert className="w-3 h-3" />
                        <span>
                          {excusedRecords.length} Excused (
                          {excusedRecords
                            .map((r) => r.swimmer?.nickname || r.swimmer?.full_name.split(" ")[0])
                            .join(", ")}
                          )
                        </span>
                      </span>
                    )}
                    {absentRecords.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-coral/10 border border-coral/30 text-coral font-bold">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{absentRecords.length} Absent</span>
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
