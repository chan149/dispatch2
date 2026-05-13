/* ═══════════════════════════════════════════════════════════════
   PANABO CITY EMERGENCY DISPATCH SYSTEM
   dispatch.js  —  Leaflet + Leaflet Routing Machine (OSRM)

   Flow:
     1. Backend runs Dijkstra → returns ordered waypoints
     2. Frontend feeds those waypoints to LRM (OSRM engine)
     3. OSRM snaps each waypoint to the real road and draws
        the road-following route — zero straight lines ever.
   ═══════════════════════════════════════════════════════════════ */

'use strict';

// ── Constants ────────────────────────────────────────────────────
const PANABO_CENTER = [7.3084, 125.6847];
const PANABO_BOUNDS = [[7.28, 125.65], [7.34, 125.71]];

// Emergency vehicle colours per station type
const TYPE_COLOR = {
    FIRE:    '#e8311a',
    POLICE:  '#1a8fe8',
    MEDICAL: '#22c55e',
    RESCUE:  '#f5a623',
};
const INCIDENT_COLORS = {
    FIRE:     '#e8311a',
    MEDICAL:  '#22c55e',
    ACCIDENT: '#f5a623',
    CRIME:    '#8b5cf6',
    FLOOD:    '#1a8fe8',
};

// ── State ────────────────────────────────────────────────────────
let map;
let stationMarkers  = {};   // stationId → L.Marker
let incidentMarkers = {};   // incidentId → L.Marker
let graphLayer      = null; // road-graph overlay
let activeControl   = null; // current LRM routing control
let activeIncidentId = null; // incident selected for dispatch modal
let currentFilter   = 'ALL';
let clickedLatLng   = null; // lat/lng from map click (for report modal)
let graphVisible    = false;

// ── Boot ─────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    renderIncidentList(SERVER_INCIDENTS);
    renderStationList(SERVER_STATIONS);
    startClock();
});

// ════════════════════════════════════════════════════════════════
//  MAP INITIALISATION
// ════════════════════════════════════════════════════════════════
function initMap() {
    map = L.map('map', {
        center: PANABO_CENTER,
        zoom: 14,
        zoomControl: true,
        attributionControl: true,
    });

    // OpenStreetMap base tile layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    // Place station markers
    SERVER_STATIONS.forEach(placeStationMarker);

    // Place incident markers
    SERVER_INCIDENTS.forEach(placeIncidentMarker);

    // Map click → capture coords for report modal
    map.on('click', (e) => {
        clickedLatLng = e.latlng;
        const modal = document.getElementById('report-modal');
        if (!modal.classList.contains('hidden')) {
            document.getElementById('inp-lat').value = e.latlng.lat.toFixed(5);
            document.getElementById('inp-lng').value = e.latlng.lng.toFixed(5);
        }
    });
}

// ════════════════════════════════════════════════════════════════
//  MARKER FACTORIES
// ════════════════════════════════════════════════════════════════
function stationIcon(type) {
    const emoji = { FIRE: '🔴', POLICE: '🔵', MEDICAL: '🟢', RESCUE: '🟡' }[type] || '⚪';
    const color = TYPE_COLOR[type] || '#888';
    return L.divIcon({
        className: '',
        html: `<div style="
            background:${color};
            color:#fff;
            width:32px;height:32px;
            border-radius:50% 50% 50% 0;
            transform:rotate(-45deg);
            border:2px solid #fff;
            box-shadow:0 2px 8px rgba(0,0,0,.5);
            display:flex;align-items:center;justify-content:center;
            font-size:14px;
        "><span style="transform:rotate(45deg)">${emoji}</span></div>`,
        iconSize:   [32, 32],
        iconAnchor: [16, 32],
        popupAnchor:[0, -34],
    });
}

function incidentIcon(type, severity) {
    const color = INCIDENT_COLORS[type] || '#8b5cf6';
    const pulse  = severity === 'CRITICAL' ? 'animation:pulse 1s infinite;' : '';
    return L.divIcon({
        className: '',
        html: `<div style="
            background:${color};
            width:20px;height:20px;
            border-radius:50%;
            border:3px solid #fff;
            box-shadow:0 0 0 3px ${color}55,0 2px 8px rgba(0,0,0,.6);
            ${pulse}
        "></div>`,
        iconSize:   [20, 20],
        iconAnchor: [10, 10],
        popupAnchor:[0, -14],
    });
}

function placeStationMarker(station) {
    const marker = L.marker([station.latitude, station.longitude], {
        icon: stationIcon(station.type),
        title: station.name,
        zIndexOffset: 100,
    }).addTo(map);

    marker.bindPopup(stationPopupHtml(station), { maxWidth: 260 });
    stationMarkers[station.id] = marker;
}

function placeIncidentMarker(incident) {
    const marker = L.marker([incident.latitude, incident.longitude], {
        icon: incidentIcon(incident.type, incident.severity),
        title: `Incident #${incident.id}`,
    }).addTo(map);

    marker.bindPopup(incidentPopupHtml(incident), { maxWidth: 280 });
    incidentMarkers[incident.id] = marker;
}

// ════════════════════════════════════════════════════════════════
//  POPUP TEMPLATES
// ════════════════════════════════════════════════════════════════
function stationPopupHtml(s) {
    return `
    <div style="font-family:'Rajdhani',sans-serif;min-width:200px">
      <div style="font-weight:700;font-size:1rem;margin-bottom:.4rem">${s.name}</div>
      <div style="font-size:.75rem;color:#666;margin-bottom:.6rem">${s.address}</div>
      <div style="font-size:.75rem;margin-bottom:.3rem">
        🚒 <b>${s.availableUnits}/${s.totalUnits}</b> units available
      </div>
      <div style="font-size:.75rem;margin-bottom:.6rem">📞 ${s.contactNumber}</div>
      <div style="display:flex;gap:.4rem;flex-wrap:wrap">
        <span style="background:${TYPE_COLOR[s.type]||'#888'};color:#fff;
          padding:.1rem .4rem;border-radius:3px;font-size:.65rem">${s.type}</span>
        <span style="background:${s.status==='ACTIVE'?'#22c55e':'#888'};color:#fff;
          padding:.1rem .4rem;border-radius:3px;font-size:.65rem">${s.status}</span>
      </div>
    </div>`;
}

function incidentPopupHtml(i) {
    const statusColor = { PENDING:'#f5a623', DISPATCHED:'#1a8fe8', RESOLVED:'#22c55e' }[i.status];
    return `
    <div style="font-family:'Rajdhani',sans-serif;min-width:210px">
      <div style="font-weight:700;font-size:1rem;margin-bottom:.3rem">
        Incident #${i.id} — ${i.type}
      </div>
      <div style="font-size:.75rem;color:#666;margin-bottom:.5rem">${i.address||'Unknown location'}</div>
      <div style="font-size:.8rem;margin-bottom:.3rem">${i.description||''}</div>
      <div style="display:flex;gap:.4rem;margin-bottom:.6rem;flex-wrap:wrap">
        <span style="background:${INCIDENT_COLORS[i.type]||'#888'};color:#fff;
          padding:.1rem .4rem;border-radius:3px;font-size:.65rem">${i.type}</span>
        <span style="background:${statusColor};color:#fff;
          padding:.1rem .4rem;border-radius:3px;font-size:.65rem">${i.status}</span>
        <span style="border:1px solid #ccc;
          padding:.1rem .4rem;border-radius:3px;font-size:.65rem">${i.severity}</span>
      </div>
      ${i.status === 'PENDING' ? `
        <div style="display:flex;gap:.4rem">
          <button onclick="openDispatchModal(${i.id})"
            style="background:#1a8fe8;color:#fff;border:none;border-radius:4px;
              padding:.3rem .6rem;cursor:pointer;font-size:.7rem;font-weight:600">
            🚒 Dispatch
          </button>
          <button onclick="drawNearestRoute(${i.id})"
            style="background:#0fc4c4;color:#000;border:none;border-radius:4px;
              padding:.3rem .6rem;cursor:pointer;font-size:.7rem;font-weight:600">
            📍 Best Route
          </button>
        </div>` : ''}
    </div>`;
}

// ════════════════════════════════════════════════════════════════
//  DIJKSTRA + OSRM ROUTING  ← The core of the system
// ════════════════════════════════════════════════════════════════

/**
 * Main routing function.
 *
 * 1. POST to /api/route/station-to-incident  → backend runs Dijkstra
 * 2. Backend returns ordered waypoints (graph nodes)
 * 3. Feed waypoints to Leaflet Routing Machine (OSRM engine)
 * 4. OSRM snaps each waypoint to the actual road → curved road path
 *
 * ⚠️  NO L.polyline is used anywhere. The route is 100% OSRM-drawn.
 */
async function drawRoute(stationId, incidentId) {
    clearActiveRoute();

    try {
        showRouteLoading(true);

        // ── Step 1: Run Dijkstra on the backend ──────────────────
        const res = await fetch('/api/route/station-to-incident', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stationId, incidentId }),
        });
        const data = await res.json();

        if (!data.reachable) {
            showRouteError('No path found between station and incident.');
            return;
        }

        // ── Step 2: Convert Dijkstra waypoints to L.latLng ───────
        //    data.waypoints = [[lat,lng], [lat,lng], ...]
        const lrmWaypoints = data.waypoints.map(([lat, lng]) =>
            L.Routing.waypoint(L.latLng(lat, lng))
        );

        // ── Step 3: Feed to LRM / OSRM ───────────────────────────
        //    OSRM will snap every waypoint to the real road
        //    and draw the road-following polyline automatically.
        activeControl = L.Routing.control({
            waypoints: lrmWaypoints,
            router: L.Routing.osrmv1({
                serviceUrl: 'https://router.project-osrm.org/route/v1',
                profile:    'driving',              // car/truck routing
            }),
            routeWhileDragging:  false,
            addWaypoints:        false,
            draggableWaypoints:  false,
            fitSelectedRoutes:   true,
            show:                false,             // hide the turn-by-turn panel
            lineOptions: {
                styles: [
                    // Outer glow
                    { color: '#0fc4c4', opacity: 0.4, weight: 10 },
                    // Main route line
                    { color: '#0fc4c4', opacity: 0.95, weight: 4 },
                ],
                extendToWaypoints:  true,
                missingRouteTolerance: 0,
            },
            createMarker: () => null,   // suppress LRM's own markers
        }).addTo(map);

        // ── Step 4: Update info panel when OSRM responds ─────────
        activeControl.on('routesfound', (e) => {
            const route = e.routes[0];
            const osrmKm  = (route.summary.totalDistance / 1000).toFixed(2);
            const osrmMin = Math.ceil(route.summary.totalTime / 60);

            showRoutePanel({
                title:    `Station → Incident #${incidentId}`,
                distance: `${osrmKm} km  (Dijkstra: ${data.totalDistanceKm} km)`,
                eta:      `~${osrmMin} min  (Dijkstra: ${data.totalTimeMinutes} min)`,
                roads:    data.roadSegments || [],
            });
        });

        activeControl.on('routingerror', (e) => {
            console.error('OSRM routing error:', e.error);
            showRouteError('OSRM could not compute the road path. Check network.');
        });

    } catch (err) {
        console.error('drawRoute error:', err);
        showRouteError('Failed to compute route. See console.');
    } finally {
        showRouteLoading(false);
    }
}

/**
 * Auto-select the nearest station (via Dijkstra) and draw its route.
 */
async function drawNearestRoute(incidentId) {
    clearActiveRoute();
    showRouteLoading(true);

    try {
        const res  = await fetch('/api/route/nearest-station', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ incidentId }),
        });
        const data = await res.json();

        if (!data.reachable) {
            showRouteError('No available station can reach this incident.');
            return;
        }

        const lrmWaypoints = data.waypoints.map(([lat, lng]) =>
            L.Routing.waypoint(L.latLng(lat, lng))
        );

        activeControl = L.Routing.control({
            waypoints: lrmWaypoints,
            router: L.Routing.osrmv1({
                serviceUrl: 'https://router.project-osrm.org/route/v1',
                profile:    'driving',
            }),
            routeWhileDragging:  false,
            addWaypoints:        false,
            draggableWaypoints:  false,
            fitSelectedRoutes:   true,
            show:                false,
            lineOptions: {
                styles: [
                    { color: '#f5a623', opacity: 0.35, weight: 12 },
                    { color: '#f5a623', opacity: 1.0,  weight: 4  },
                ],
                extendToWaypoints: true,
            },
            createMarker: () => null,
        }).addTo(map);

        activeControl.on('routesfound', (e) => {
            const route  = e.routes[0];
            const osrmKm = (route.summary.totalDistance / 1000).toFixed(2);
            const osrmMin= Math.ceil(route.summary.totalTime / 60);
            showRoutePanel({
                title:    `Best: ${data.selectedStationName}`,
                distance: `${osrmKm} km`,
                eta:      `~${osrmMin} min  (Dijkstra: ${data.totalTimeMinutes} min)`,
                roads:    data.roadSegments || [],
            });
        });

        // Highlight the nearest station marker
        if (data.selectedStationId && stationMarkers[data.selectedStationId]) {
            stationMarkers[data.selectedStationId].openPopup();
        }

    } catch (err) {
        console.error('drawNearestRoute error:', err);
        showRouteError('Failed to compute nearest route.');
    } finally {
        showRouteLoading(false);
    }
}

/** Remove the current LRM routing control from the map. */
function clearActiveRoute() {
    if (activeControl) {
        map.removeControl(activeControl);
        activeControl = null;
    }
    document.getElementById('route-info').classList.add('hidden');
}

// ════════════════════════════════════════════════════════════════
//  ROAD GRAPH OVERLAY  (shows Dijkstra nodes + edges on the map)
// ════════════════════════════════════════════════════════════════
async function toggleGraphOverlay() {
    if (graphVisible) {
        if (graphLayer) { map.removeLayer(graphLayer); graphLayer = null; }
        graphVisible = false;
        return;
    }
    try {
        const [nodesRes, edgesRes] = await Promise.all([
            fetch('/api/route/graph/nodes').then(r => r.json()),
            fetch('/api/route/graph/edges').then(r => r.json()),
        ]);

        graphLayer = L.layerGroup();

        // Draw edges as thin dashed lines
        const drawn = new Set();
        edgesRes.forEach(e => {
            const key = [e.fromLat, e.fromLng, e.toLat, e.toLng].join(',');
            const rev = [e.toLat, e.toLng, e.fromLat, e.fromLng].join(',');
            if (drawn.has(rev)) return;   // skip duplicate reverse edge
            drawn.add(key);

            const color = {
                HIGHWAY:   '#e8311a',
                ARTERIAL:  '#f5a623',
                COLLECTOR: '#1a8fe8',
                LOCAL:     '#555',
            }[e.type] || '#555';

            L.polyline([[e.fromLat, e.fromLng], [e.toLat, e.toLng]], {
                color, weight: 2, opacity: 0.7, dashArray: '4 4',
            }).bindTooltip(`${e.road} — ${e.timeMin} min`, { sticky: true })
              .addTo(graphLayer);
        });

        // Draw node dots
        nodesRes.forEach(n => {
            const color = {
                INTERSECTION: '#fff',
                STATION:      '#0fc4c4',
                WAYPOINT:     '#888',
                INCIDENT:     '#e8311a',
            }[n.type] || '#fff';
            L.circleMarker([n.lat, n.lng], {
                radius: n.type === 'STATION' ? 6 : 4,
                color, fillColor: color, fillOpacity: 0.9, weight: 1,
            }).bindTooltip(`[${n.id}] ${n.name}`, { sticky: true })
              .addTo(graphLayer);
        });

        graphLayer.addTo(map);
        graphVisible = true;
    } catch (err) {
        console.error('Graph overlay error:', err);
    }
}

// ════════════════════════════════════════════════════════════════
//  SIDEBAR — INCIDENT LIST
// ════════════════════════════════════════════════════════════════
function renderIncidentList(incidents) {
    const container = document.getElementById('incident-list');
    const filtered  = currentFilter === 'ALL'
        ? incidents
        : incidents.filter(i => i.status === currentFilter);

    if (filtered.length === 0) {
        container.innerHTML = `
          <div style="padding:1.5rem;text-align:center;color:var(--text3);font-size:.8rem">
            No incidents found
          </div>`;
        return;
    }

    container.innerHTML = filtered.map(i => {
        const timeStr = i.reportedAt
            ? new Date(i.reportedAt).toLocaleTimeString('en-PH', { hour:'2-digit', minute:'2-digit' })
            : '—';
        return `
        <div class="incident-card" onclick="focusIncident(${i.id})">
          <div class="card-top">
            <span class="card-type-badge badge--${i.type}">${i.type}</span>
            <span class="card-severity sev--${i.severity}">${i.severity}</span>
            <span class="card-status status--${i.status}">${i.status}</span>
          </div>
          <div class="card-address">📍 ${i.address || 'Unknown location'}</div>
          <div class="card-desc">${i.description || ''}</div>
          <div class="card-time">🕐 ${timeStr}</div>
          <div class="card-actions">
            ${i.status === 'PENDING' ? `
              <button class="btn btn--route"
                onclick="event.stopPropagation(); drawNearestRoute(${i.id})">
                🗺 Best Route
              </button>
              <button class="btn btn--dispatch"
                onclick="event.stopPropagation(); openDispatchModal(${i.id})">
                🚒 Dispatch
              </button>` : ''}
            ${i.status === 'DISPATCHED' ? `
              <button class="btn btn--route"
                onclick="event.stopPropagation(); drawRoute(${i.assignedStationId}, ${i.id})">
                🗺 View Route
              </button>
              <button class="btn btn--resolve"
                onclick="event.stopPropagation(); resolveIncident(${i.id})">
                ✓ Resolve
              </button>` : ''}
          </div>
        </div>`;
    }).join('');
}

function filterIncidents(status) {
    currentFilter = status;
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('filter-btn--active'));
    event.target.classList.add('filter-btn--active');
    renderIncidentList(SERVER_INCIDENTS);
}

function focusIncident(id) {
    const marker = incidentMarkers[id];
    if (marker) {
        map.flyTo(marker.getLatLng(), 16, { duration: 0.8 });
        marker.openPopup();
    }
}

// ════════════════════════════════════════════════════════════════
//  SIDEBAR — STATION LIST
// ════════════════════════════════════════════════════════════════
function renderStationList(stations) {
    const container = document.getElementById('station-list');
    container.innerHTML = stations.map(s => `
      <div class="station-card" onclick="focusStation(${s.id})">
        <div class="station-name">
          <span style="color:${TYPE_COLOR[s.type]||'#888'}">●</span> ${s.name}
        </div>
        <div class="station-meta">📍 ${s.address}</div>
        <div class="station-meta">📞 ${s.contactNumber}</div>
        <div class="station-units">
          Units: ${s.availableUnits}/${s.totalUnits} available
        </div>
      </div>`
    ).join('');
}

function focusStation(id) {
    const marker = stationMarkers[id];
    if (marker) {
        map.flyTo(marker.getLatLng(), 16, { duration: 0.8 });
        marker.openPopup();
    }
}

// ════════════════════════════════════════════════════════════════
//  TAB SWITCHING
// ════════════════════════════════════════════════════════════════
function showTab(name) {
    document.querySelectorAll('.tab-content').forEach(t => t.classList.add('hidden'));
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('tab--active'));
    document.getElementById(`tab-${name}`).classList.remove('hidden');
    event.target.classList.add('tab--active');
}

// ════════════════════════════════════════════════════════════════
//  REPORT INCIDENT MODAL
// ════════════════════════════════════════════════════════════════
function openReportModal() {
    document.getElementById('modal-overlay').classList.remove('hidden');
    document.getElementById('report-modal').classList.remove('hidden');
}
function closeReportModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('report-modal').classList.add('hidden');
}

async function submitIncident() {
    const payload = {
        type:            document.getElementById('inp-type').value,
        severity:        document.getElementById('inp-severity').value,
        address:         document.getElementById('inp-address').value,
        latitude:        parseFloat(document.getElementById('inp-lat').value),
        longitude:       parseFloat(document.getElementById('inp-lng').value),
        description:     document.getElementById('inp-desc').value,
        reporterName:    document.getElementById('inp-reporter').value,
        reporterContact: document.getElementById('inp-contact').value,
    };

    try {
        const res  = await fetch('/api/incidents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const incident = await res.json();

        SERVER_INCIDENTS.push(incident);
        placeIncidentMarker(incident);
        renderIncidentList(SERVER_INCIDENTS);
        updateStatPills();
        closeReportModal();

        // Zoom to the new incident
        map.flyTo([incident.latitude, incident.longitude], 16);
        setTimeout(() => incidentMarkers[incident.id]?.openPopup(), 900);
    } catch (err) {
        alert('Failed to submit incident: ' + err.message);
    }
}

// ════════════════════════════════════════════════════════════════
//  DISPATCH MODAL
// ════════════════════════════════════════════════════════════════
function openDispatchModal(incidentId) {
    activeIncidentId = incidentId;
    const container = document.getElementById('dispatch-station-list');

    container.innerHTML = SERVER_STATIONS
        .filter(s => s.status === 'ACTIVE' && s.availableUnits > 0)
        .map(s => `
          <div class="station-card" style="cursor:pointer"
               onclick="selectDispatchStation(${s.id})">
            <div class="station-name">
              <span style="color:${TYPE_COLOR[s.type]}">●</span> ${s.name}
            </div>
            <div class="station-meta">${s.type} · ${s.availableUnits} units available</div>
            <div style="margin-top:.4rem">
              <button class="btn btn--route" style="font-size:.7rem"
                onclick="event.stopPropagation();
                         drawRoute(${s.id}, ${incidentId});
                         closeDispatchModal()">
                🗺 Preview Route
              </button>
            </div>
          </div>`)
        .join('');

    document.getElementById('modal-overlay').classList.remove('hidden');
    document.getElementById('dispatch-modal').classList.remove('hidden');
}

function closeDispatchModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('dispatch-modal').classList.add('hidden');
    activeIncidentId = null;
}

async function selectDispatchStation(stationId) {
    if (!activeIncidentId) return;
    try {
        await fetch(`/api/incidents/${activeIncidentId}/dispatch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stationId }),
        });

        const incident = SERVER_INCIDENTS.find(i => i.id === activeIncidentId);
        if (incident) {
            incident.status            = 'DISPATCHED';
            incident.assignedStationId = stationId;
        }
        renderIncidentList(SERVER_INCIDENTS);
        updateStatPills();
        closeDispatchModal();

        // Automatically draw the Dijkstra + OSRM route
        drawRoute(stationId, activeIncidentId);

    } catch (err) {
        alert('Dispatch failed: ' + err.message);
    }
}

async function resolveIncident(incidentId) {
    try {
        await fetch(`/api/incidents/${incidentId}/resolve`, { method: 'POST' });
        const incident = SERVER_INCIDENTS.find(i => i.id === incidentId);
        if (incident) incident.status = 'RESOLVED';
        renderIncidentList(SERVER_INCIDENTS);
        updateStatPills();
        clearActiveRoute();
    } catch (err) {
        alert('Resolve failed: ' + err.message);
    }
}

// ════════════════════════════════════════════════════════════════
//  ROUTE INFO PANEL
// ════════════════════════════════════════════════════════════════
function showRoutePanel({ title, distance, eta, roads }) {
    document.getElementById('route-title').textContent    = title;
    document.getElementById('route-distance').textContent = distance;
    document.getElementById('route-eta').textContent      = eta;

    const roadEl = document.querySelector('.route-info__val--road');
    if (roadEl) roadEl.textContent = roads.join(' → ') || 'Road network';

    document.getElementById('route-info').classList.remove('hidden');
}

function showRouteLoading(show) {
    const panel = document.getElementById('route-info');
    if (show) {
        panel.classList.remove('hidden');
        document.getElementById('route-title').textContent    = 'Computing route…';
        document.getElementById('route-distance').textContent = '—';
        document.getElementById('route-eta').textContent      = '—';
    }
}

function showRouteError(msg) {
    document.getElementById('route-info').classList.remove('hidden');
    document.getElementById('route-title').textContent    = '⚠ Route Error';
    document.getElementById('route-distance').textContent = msg;
    document.getElementById('route-eta').textContent      = '—';
}

// ════════════════════════════════════════════════════════════════
//  STAT PILLS (header counters)
// ════════════════════════════════════════════════════════════════
function updateStatPills() {
    const pending    = SERVER_INCIDENTS.filter(i => i.status === 'PENDING').length;
    const dispatched = SERVER_INCIDENTS.filter(i => i.status === 'DISPATCHED').length;
    document.querySelector('#pill-pending .stat-pill__num').textContent    = pending;
    document.querySelector('#pill-dispatched .stat-pill__num').textContent = dispatched;
}

// ════════════════════════════════════════════════════════════════
//  CLOCK
// ════════════════════════════════════════════════════════════════
function startClock() {
    function tick() {
        document.getElementById('clock').textContent =
            new Date().toLocaleTimeString('en-PH', { hour12: false });
    }
    tick();
    setInterval(tick, 1000);
}
