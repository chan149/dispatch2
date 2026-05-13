package com.panabo.dispatch.graph;

import java.util.List;
import com.panabo.dispatch.graph.GraphNode;

/**
 * Immutable result object returned by DijkstraService.
 * Contains the ordered path of nodes, total distance, and total travel time.
 */
public class DijkstraResult {

    private final List<GraphNode> path;          // Ordered list of nodes (source → target)
    private final List<GraphEdge> edges;         // Corresponding edges
    private final double totalDistanceKm;
    private final double totalTimeMinutes;
    private final boolean reachable;             // false if no path found
    private final String summary;

    // ── Constructor: reachable path ──────────────────────────────
    public DijkstraResult(List<GraphNode> path, List<GraphEdge> edges,
                          double totalDistanceKm, double totalTimeMinutes) {
        this.path             = path;
        this.edges            = edges;
        this.totalDistanceKm  = totalDistanceKm;
        this.totalTimeMinutes = totalTimeMinutes;
        this.reachable        = true;
        this.summary          = buildSummary(path, totalDistanceKm, totalTimeMinutes);
    }

    // ── Constructor: no path found ───────────────────────────────
    public DijkstraResult() {
        this.path             = List.of();
        this.edges            = List.of();
        this.totalDistanceKm  = Double.MAX_VALUE;
        this.totalTimeMinutes = Double.MAX_VALUE;
        this.reachable        = false;
        this.summary          = "No route found";
    }

    private String buildSummary(List<GraphNode> path, double km, double minutes) {
        if (path.isEmpty()) return "Empty path";
        String start = path.get(0).getName();
        String end   = path.get(path.size() - 1).getName();
        return String.format("Route: %s → %s | %.2f km | %.0f min", start, end, km, minutes);
    }

    // ── Getters ──────────────────────────────────────────────────
    public List<GraphNode> getPath()              { return path; }
    public List<GraphEdge> getEdges()             { return edges; }
    public double          getTotalDistanceKm()   { return totalDistanceKm; }
    public double          getTotalTimeMinutes()  { return totalTimeMinutes; }
    public boolean         isReachable()          { return reachable; }
    public String          getSummary()           { return summary; }

    /** Convenience: extract [lat, lng] pairs for the frontend Leaflet waypoints */
    public double[][] getLatLngArray() {
        return path.stream()
                .map(n -> new double[]{n.getLatitude(), n.getLongitude()})
                .toArray(double[][]::new);
    }

    @Override
    public String toString() { return summary; }
}
