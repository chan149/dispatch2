package com.panabo.dispatch.graph;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.*;

/**
 * ═══════════════════════════════════════════════════════════════
 *  DIJKSTRA'S SHORTEST PATH ALGORITHM
 *  Panabo City Emergency Dispatch System
 * ═══════════════════════════════════════════════════════════════
 *
 *  Finds the minimum-weight path between two nodes in the road
 *  graph. Edge weights represent travel time in minutes.
 *
 *  Time Complexity : O((V + E) log V) with a priority queue
 *  Space Complexity: O(V + E)
 *
 *  V = number of road nodes (intersections/waypoints)
 *  E = number of road segments (edges)
 * ═══════════════════════════════════════════════════════════════
 */
public class DijkstraAlgorithm {

    private static final Logger log = LoggerFactory.getLogger(DijkstraAlgorithm.class);

    // Adjacency list: nodeId → list of outgoing edges
    private final Map<String, List<GraphEdge>> adjacencyList;

    public DijkstraAlgorithm(Map<String, List<GraphEdge>> adjacencyList) {
        this.adjacencyList = adjacencyList;
    }

    /**
     * Run Dijkstra from {@code sourceId} to {@code targetId}.
     *
     * @param sourceId  ID of the starting GraphNode
     * @param targetId  ID of the destination GraphNode
     * @param allNodes  Map of all nodes in the graph (id → GraphNode)
     * @return          DijkstraResult with the shortest path, or unreachable result
     */
    public DijkstraResult findShortestPath(String sourceId, String targetId,
                                           Map<String, GraphNode> allNodes) {

        log.debug("Dijkstra: {} → {}", sourceId, targetId);

        if (!allNodes.containsKey(sourceId) || !allNodes.containsKey(targetId)) {
            log.warn("Source or target node not found in graph.");
            return new DijkstraResult();
        }

        if (sourceId.equals(targetId)) {
            GraphNode single = allNodes.get(sourceId);
            return new DijkstraResult(List.of(single), List.of(), 0.0, 0.0);
        }

        // ── Step 1: Initialize data structures ───────────────────
        //
        //  dist[id]   = current best known travel time from source to id
        //  prev[id]   = the edge used to arrive at id on the best path
        //  visited    = set of permanently settled nodes
        //  pq         = min-heap ordered by dist value (priority queue)

        Map<String, Double>    dist    = new HashMap<>();
        Map<String, GraphEdge> prev    = new HashMap<>();
        Set<String>            visited = new HashSet<>();

        // PriorityQueue entry: [nodeId, distanceValue]
        // Ordered by distanceValue ascending (min-heap)
        PriorityQueue<double[]> pq = new PriorityQueue<>(
                Comparator.comparingDouble(entry -> entry[1])
        );
        // We store nodeId encoded as a parallel String array for lookup
        Map<Double, String> pqIdMap = new LinkedHashMap<>(); // not thread-safe, single use

        // Use a proper PQ with [cost, nodeIndex] pattern via a wrapper
        PriorityQueue<NodeEntry> minHeap = new PriorityQueue<>(
                Comparator.comparingDouble(e -> e.cost)
        );

        // All distances start at infinity except the source
        for (String id : allNodes.keySet()) {
            dist.put(id, Double.MAX_VALUE);
        }
        dist.put(sourceId, 0.0);
        minHeap.offer(new NodeEntry(sourceId, 0.0));

        // ── Step 2: Relaxation loop ───────────────────────────────
        //
        //  While the heap is not empty:
        //    1. Extract the node u with the smallest tentative distance.
        //    2. If u is already settled, skip it (stale heap entry).
        //    3. Mark u as settled (visited).
        //    4. For each neighbor v reachable via edge (u → v):
        //         newCost = dist[u] + weight(u, v)
        //         If newCost < dist[v]:
        //           update dist[v] = newCost
        //           record prev[v] = edge (u → v)
        //           push v into the heap with newCost

        while (!minHeap.isEmpty()) {
            NodeEntry current = minHeap.poll();
            String u = current.nodeId;

            // Early exit if we reached the target
            if (u.equals(targetId)) {
                log.debug("Dijkstra settled target '{}' with cost {:.2f} min",
                        targetId, dist.get(targetId));
                break;
            }

            // Skip stale entries (a node may be pushed multiple times)
            if (visited.contains(u)) continue;
            visited.add(u);

            // Relax all edges from u
            List<GraphEdge> neighbors = adjacencyList.getOrDefault(u, Collections.emptyList());
            for (GraphEdge edge : neighbors) {
                String v       = edge.getTo().getId();
                double newCost = dist.get(u) + edge.getWeightMinutes();

                if (newCost < dist.getOrDefault(v, Double.MAX_VALUE)) {
                    dist.put(v, newCost);
                    prev.put(v, edge);
                    minHeap.offer(new NodeEntry(v, newCost));
                }
            }
        }

        // ── Step 3: Check reachability ────────────────────────────
        if (dist.getOrDefault(targetId, Double.MAX_VALUE) == Double.MAX_VALUE) {
            log.warn("Dijkstra: target '{}' is not reachable from '{}'", targetId, sourceId);
            return new DijkstraResult();
        }

        // ── Step 4: Reconstruct path by tracing back via prev[] ──
        //
        //  Starting from the target, follow the prev[] map back to
        //  the source, collecting nodes and edges along the way.
        //  Reverse the collected list to get source → target order.

        LinkedList<GraphNode> pathNodes = new LinkedList<>();
        LinkedList<GraphEdge> pathEdges = new LinkedList<>();
        double totalDistance = 0.0;

        String cursor = targetId;
        while (prev.containsKey(cursor)) {
            GraphEdge edge = prev.get(cursor);
            pathNodes.addFirst(edge.getTo());
            pathEdges.addFirst(edge);
            totalDistance += edge.getDistanceKm();
            cursor = edge.getFrom().getId();
        }
        // Add the source node at the front
        pathNodes.addFirst(allNodes.get(sourceId));

        double totalTime = dist.get(targetId);

        log.info("Dijkstra complete: {} nodes, {:.2f} km, {:.1f} min",
                pathNodes.size(), totalDistance, totalTime);

        return new DijkstraResult(
                new ArrayList<>(pathNodes),
                new ArrayList<>(pathEdges),
                totalDistance,
                totalTime
        );
    }

    // ── Inner class: Priority Queue entry ────────────────────────
    private static class NodeEntry {
        final String nodeId;
        final double cost;

        NodeEntry(String nodeId, double cost) {
            this.nodeId = nodeId;
            this.cost   = cost;
        }
    }
}
