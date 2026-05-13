package com.panabo.dispatch.controller;

import com.panabo.dispatch.graph.DijkstraResult;
import com.panabo.dispatch.graph.GraphEdge;
import com.panabo.dispatch.graph.GraphNode;
import com.panabo.dispatch.model.*;
import com.panabo.dispatch.service.DijkstraService;
import com.panabo.dispatch.service.IncidentService;
import com.panabo.dispatch.service.StationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

/**
 * ═══════════════════════════════════════════════════════════════
 *  ROUTE CONTROLLER
 *  Exposes Dijkstra-powered routing endpoints for the frontend.
 * ═══════════════════════════════════════════════════════════════
 *
 *  Endpoints:
 *
 *    POST /api/route/station-to-incident
 *         Body: { stationId, incidentId }
 *         → Dijkstra path from a specific station to an incident
 *
 *    POST /api/route/nearest-station
 *         Body: { incidentId }
 *         → Find the nearest station automatically and return path
 *
 *    POST /api/route/coords
 *         Body: { stationLat, stationLng, incidentLat, incidentLng }
 *         → Raw coordinate routing (no ID needed)
 *
 *    GET  /api/route/graph/nodes
 *         → Returns all graph nodes (for map overlay)
 *
 *    GET  /api/route/graph/edges
 *         → Returns all graph edges (for network visualisation)
 * ═══════════════════════════════════════════════════════════════
 */
@RestController
@RequestMapping("/api/route")
@CrossOrigin(origins = "*")
public class RouteController {

    private static final Logger log = LoggerFactory.getLogger(RouteController.class);

    @Autowired private DijkstraService  dijkstraService;
    @Autowired private StationService   stationService;
    @Autowired private IncidentService  incidentService;

    // ─── Station → Incident (by ID) ──────────────────────────────

    /**
     * Run Dijkstra from a specific station to a specific incident.
     * Body: { "stationId": 1, "incidentId": 2 }
     */
    @PostMapping("/station-to-incident")
    public ResponseEntity<?> routeStationToIncident(@RequestBody Map<String, Long> body) {
        Long stationId  = body.get("stationId");
        Long incidentId = body.get("incidentId");

        if (stationId == null || incidentId == null) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "stationId and incidentId are required"));
        }

        Optional<Station>  stOpt = stationService.getStationById(stationId);
        Optional<Incident> inOpt = incidentService.getIncidentById(incidentId);

        if (stOpt.isEmpty()) return ResponseEntity.badRequest()
                .body(Map.of("error", "Station not found: " + stationId));
        if (inOpt.isEmpty()) return ResponseEntity.badRequest()
                .body(Map.of("error", "Incident not found: " + incidentId));

        DijkstraResult result = dijkstraService.findRoute(stOpt.get(), inOpt.get());
        RouteResult    dto    = toDto(result);
        dto.setSelectedStationId(stationId);
        dto.setSelectedStationName(stOpt.get().getName());

        log.info("Route computed: {}", result.getSummary());
        return ResponseEntity.ok(dto);
    }

    // ─── Auto nearest station → Incident ─────────────────────────

    /**
     * Dijkstra-selects the nearest station automatically.
     * Body: { "incidentId": 2 }
     */
    @PostMapping("/nearest-station")
    public ResponseEntity<?> nearestStationToIncident(@RequestBody Map<String, Long> body) {
        Long incidentId = body.get("incidentId");
        if (incidentId == null) return ResponseEntity.badRequest()
                .body(Map.of("error", "incidentId is required"));

        Optional<Incident> inOpt = incidentService.getIncidentById(incidentId);
        if (inOpt.isEmpty()) return ResponseEntity.badRequest()
                .body(Map.of("error", "Incident not found: " + incidentId));

        List<Station> allStations = stationService.getAllStations().stream()
                .filter(s -> s.getStatus().equals("ACTIVE") && s.getAvailableUnits() > 0)
                .toList();

        Map.Entry<Station, DijkstraResult> best =
                dijkstraService.findNearestStation(allStations, inOpt.get());

        if (best == null) return ResponseEntity.ok(Map.of("reachable", false,
                "message", "No available station can reach the incident"));

        RouteResult dto = toDto(best.getValue());
        dto.setSelectedStationId(best.getKey().getId());
        dto.setSelectedStationName(best.getKey().getName());
        return ResponseEntity.ok(dto);
    }

    // ─── Raw coordinate routing ───────────────────────────────────

    /**
     * Route between arbitrary coordinates (no station/incident records needed).
     */
    @PostMapping("/coords")
    public ResponseEntity<?> routeByCoords(@RequestBody RouteRequest req) {
        DijkstraResult result = dijkstraService.findRouteByCoords(
                req.getStationLat(), req.getStationLng(),
                req.getIncidentLat(), req.getIncidentLng());

        return ResponseEntity.ok(toDto(result));
    }

    // ─── Graph inspection endpoints ───────────────────────────────

    /** Returns all graph nodes (for rendering the road network overlay). */
    @GetMapping("/graph/nodes")
    public ResponseEntity<List<Map<String, Object>>> getGraphNodes() {
        List<Map<String, Object>> list = dijkstraService.getGraph().getNodes().values()
                .stream()
                .map(n -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id",       n.getId());
                    m.put("name",     n.getName());
                    m.put("lat",      n.getLatitude());
                    m.put("lng",      n.getLongitude());
                    m.put("road",     n.getRoadName());
                    m.put("type",     n.getType().name());
                    return m;
                })
                .collect(Collectors.toList());
        return ResponseEntity.ok(list);
    }

    /** Returns all graph edges (for rendering the road network overlay). */
    @GetMapping("/graph/edges")
    public ResponseEntity<List<Map<String, Object>>> getGraphEdges() {
        List<Map<String, Object>> list = new ArrayList<>();
        dijkstraService.getGraph().getAdjacencyList().forEach((fromId, edges) ->
            edges.forEach(e -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("from",     e.getFrom().getId());
                m.put("to",       e.getTo().getId());
                m.put("fromLat",  e.getFrom().getLatitude());
                m.put("fromLng",  e.getFrom().getLongitude());
                m.put("toLat",    e.getTo().getLatitude());
                m.put("toLng",    e.getTo().getLongitude());
                m.put("distKm",   e.getDistanceKm());
                m.put("timeMin",  Math.round(e.getWeightMinutes() * 10.0) / 10.0);
                m.put("road",     e.getRoadName());
                m.put("type",     e.getRoadType().name());
                list.add(m);
            })
        );
        return ResponseEntity.ok(list);
    }

    // ─── Converter ────────────────────────────────────────────────

    private RouteResult toDto(DijkstraResult result) {
        RouteResult dto = new RouteResult();
        dto.setReachable(result.isReachable());
        dto.setSummary(result.getSummary());

        if (result.isReachable()) {
            dto.setTotalDistanceKm(
                    Math.round(result.getTotalDistanceKm() * 100.0) / 100.0);
            dto.setTotalTimeMinutes(
                    Math.round(result.getTotalTimeMinutes() * 10.0) / 10.0);

            // Convert node path → [lat, lng] pairs for Leaflet
            List<double[]> waypoints = result.getPath().stream()
                    .map(n -> new double[]{n.getLatitude(), n.getLongitude()})
                    .collect(Collectors.toList());
            dto.setWaypoints(waypoints);

            // Road segment names along the path
            List<String> roads = result.getEdges().stream()
                    .map(GraphEdge::getRoadName)
                    .distinct()
                    .collect(Collectors.toList());
            dto.setRoadSegments(roads);
        }

        return dto;
    }
}
