document.addEventListener('DOMContentLoaded', () => {
    // --- MAP AND UI INITIALIZATION ---
    const map = L.map('map').setView([20.5937, 78.9629], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    const resultsDiv = document.getElementById('results');
    let routeLayer = L.layerGroup().addTo(map);
    let exploredLayer = L.layerGroup().addTo(map);

    // --- GRAPH AND CACHE DEFINITION ---
    const graph = {
        nodes: {
            'Delhi': { lat: 28.6139, lon: 77.2090 }, 'Mumbai': { lat: 19.0760, lon: 72.8777 },
            'Kolkata': { lat: 22.5726, lon: 88.3639 }, 'Chennai': { lat: 13.0827, lon: 80.2707 },
            'Bangalore': { lat: 12.9716, lon: 77.5946 }, 'Hyderabad': { lat: 17.3850, lon: 78.4867 },
            'Ahmedabad': { lat: 23.0225, lon: 72.5714 }, 'Pune': { lat: 18.5204, lon: 73.8567 },
            'Jaipur': { lat: 26.9124, lon: 75.7873 }, 'Lucknow': { lat: 26.8467, lon: 80.9462 },
            'Agra': { lat: 27.1767, lon: 78.0081 }, 'Varanasi': { lat: 25.3176, lon: 82.9739 },
            'Nagpur': { lat: 21.1458, lon: 79.0882 }, 'Indore': { lat: 22.7196, lon: 75.8577 },
            'Patna': { lat: 25.5941, lon: 85.1376 }, 'Bhopal': { lat: 23.2599, lon: 77.4126 },
            'Surat': { lat: 21.1702, lon: 72.8311 }, 'Visakhapatnam': { lat: 17.6868, lon: 83.2185 }
        },
        edges: [
            // Original Edges
            { from: 'Delhi', to: 'Jaipur' }, { from: 'Delhi', to: 'Lucknow' }, { from: 'Delhi', to: 'Ahmedabad' },
            { from: 'Mumbai', to: 'Pune' }, { from: 'Mumbai', to: 'Ahmedabad' }, { from: 'Mumbai', to: 'Hyderabad' },
            { from: 'Kolkata', to: 'Lucknow' }, { from: 'Kolkata', to: 'Hyderabad' },
            { from: 'Chennai', to: 'Bangalore' }, { from: 'Chennai', to: 'Hyderabad' },
            { from: 'Bangalore', to: 'Hyderabad' }, { from: 'Bangalore', to: 'Pune' },
            { from: 'Ahmedabad', to: 'Jaipur' }, { from: 'Pune', to: 'Hyderabad' },
            // New Edges
            { from: 'Delhi', to: 'Agra' }, { from: 'Agra', to: 'Lucknow' }, { from: 'Agra', to: 'Jaipur' },
            { from: 'Lucknow', to: 'Varanasi' }, { from: 'Varanasi', to: 'Patna' }, { from: 'Patna', to: 'Kolkata' },
            { from: 'Mumbai', to: 'Surat' }, { from: 'Surat', to: 'Ahmedabad' },
            { from: 'Hyderabad', to: 'Nagpur' }, { from: 'Nagpur', to: 'Bhopal' }, { from: 'Bhopal', to: 'Indore' },
            { from: 'Indore', to: 'Ahmedabad' }, { from: 'Hyderabad', to: 'Visakhapatnam' },
            { from: 'Visakhapatnam', to: 'Kolkata' }, { from: 'Chennai', to: 'Visakhapatnam' }
        ]
    };
    const roadRouteCache = new Map();

    // --- UI ELEMENT REFERENCES ---
    const visualizeBtn = document.getElementById('visualize-btn');
    const visualizeBtnText = document.getElementById('visualize-btn-text');
    const visualizeBtnLoader = document.getElementById('visualize-btn-loader');
    const startNodeSelect = document.getElementById('start-node');
    const endNodeSelect = document.getElementById('end-node');
    const algorithmSelect = document.getElementById('algorithm');

    // --- CORE LOGIC ---
    function decodePolyline(encoded) {
        var points = [];
        var index = 0, len = encoded.length;
        var lat = 0, lng = 0;
        while (index < len) {
            var b, shift = 0, result = 0;
            do {
                b = encoded.charAt(index++).charCodeAt(0) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20);
            var dlat = ((result & 1) ? ~(result >> 1) : (result >> 1));
            lat += dlat;
            shift = 0; result = 0;
            do {
                b = encoded.charAt(index++).charCodeAt(0) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20);
            var dlng = ((result & 1) ? ~(result >> 1) : (result >> 1));
            lng += dlng;
            points.push(L.latLng(lat / 1e5, lng / 1e5));
        }
        return points;
    }

    async function getRoadRoute(startLatLng, endLatLng) {
        const profile = 'driving';
        const coords = `${startLatLng.lng},${startLatLng.lat};${endLatLng.lng},${endLatLng.lat}`;
        const url = `https://router.project-osrm.org/route/v1/${profile}/${coords}?overview=full&geometries=polyline`;
        try {
            const response = await fetch(url);
            if (!response.ok) return null;
            const data = await response.json();
            if (data.code === 'Ok' && data.routes.length > 0) {
                const route = data.routes[0];
                return {
                    distance: route.distance,
                    latlngs: decodePolyline(route.geometry)
                };
            }
            return null;
        } catch (error) {
            return null;
        }
    }

    async function cacheAllRoadRoutes() {
        setVisualizeButtonLoading(true, "Loading Road Data...");
        const uniqueEdges = new Set();
        const edgePromises = graph.edges.map(edge => {
            const key1 = `${edge.from}-${edge.to}`;
            const key2 = `${edge.to}-${edge.from}`;
            if (uniqueEdges.has(key1) || uniqueEdges.has(key2)) return null;
            uniqueEdges.add(key1);
            return edge;
        }).filter(Boolean);

        for (const edge of edgePromises) {
            const key = `${edge.from}-${edge.to}`;
            if (roadRouteCache.has(key)) continue;
            const startNode = graph.nodes[edge.from];
            const endNode = graph.nodes[edge.to];
            const route = await getRoadRoute(L.latLng(startNode.lat, startNode.lon), L.latLng(endNode.lat, endNode.lon));
            if (route) {
                roadRouteCache.set(key, route);
                roadRouteCache.set(`${edge.to}-${edge.from}`, route);
            }
            await new Promise(resolve => setTimeout(resolve, 250)); // Increased delay
        }
        setVisualizeButtonLoading(false, "Visualize Path");
    }

    function getCachedDistance(node1, node2) {
        const key = `${node1}-${node2}`;
        return roadRouteCache.has(key) ? roadRouteCache.get(key).distance / 1000 : haversineDistance(graph.nodes[node1], graph.nodes[node2]);
    }

    function haversineDistance(p1, p2) {
        const R = 6371;
        const dLat = (p2.lat - p1.lat) * Math.PI / 180;
        const dLon = (p2.lon - p1.lon) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function pathfindingAlgorithm(startNodeName, endNodeName, algorithm) {
        let openSet = [startNodeName];
        let cameFrom = {};
        let gScore = {};
        Object.keys(graph.nodes).forEach(node => gScore[node] = Infinity);
        gScore[startNodeName] = 0;

        let fScore = {};
        Object.keys(graph.nodes).forEach(node => fScore[node] = Infinity);
        const heuristic = (n1, n2) => algorithm === 'astar' ? haversineDistance(graph.nodes[n1], graph.nodes[n2]) : 0;
        fScore[startNodeName] = heuristic(startNodeName, endNodeName);
        
        const explorationSteps = [];

        while (openSet.length > 0) {
            let current = openSet.sort((a, b) => fScore[a] - fScore[b])[0];

            if (current === endNodeName) {
                let total_path = [current];
                while (current in cameFrom) {
                    current = cameFrom[current];
                    total_path.unshift(current);
                }
                return { path: total_path, distance: gScore[endNodeName], explored: explorationSteps };
            }

            openSet = openSet.filter(node => node !== current);

            const neighbors = graph.edges
                .filter(edge => edge.from === current || edge.to === current)
                .map(edge => edge.from === current ? edge.to : edge.from);

            for (const neighbor of neighbors) {
                explorationSteps.push({from: current, to: neighbor});

                const tentative_gScore = gScore[current] + getCachedDistance(current, neighbor);
                
                if (tentative_gScore < gScore[neighbor]) {
                    cameFrom[neighbor] = current;
                    gScore[neighbor] = tentative_gScore;
                    fScore[neighbor] = gScore[neighbor] + heuristic(neighbor, endNodeName);
                    if (!openSet.includes(neighbor)) {
                        openSet.push(neighbor);
                    }
                }
            }
        }
        return null; // No path found
    }

    visualizeBtn.addEventListener('click', async () => {
        clearAll();
        setVisualizeButtonLoading(true, "Visualizing...");
        
        const startNode = startNodeSelect.value;
        const endNode = endNodeSelect.value;
        const algorithm = algorithmSelect.value;

        if (startNode === endNode) {
            showError("Start and end cities cannot be the same.");
            setVisualizeButtonLoading(false, "Visualize Path");
            return;
        }

        setTimeout(async () => {
            const result = pathfindingAlgorithm(startNode, endNode, algorithm);

            if (result) {
                await animateExploration(result.explored, result.path);
                const pathSegments = result.path.length - 1;
                showSuccess(`Path found via ${algorithm.toUpperCase()}: Explored ${result.explored.length} paths to find the shortest route of ${pathSegments} segments. Total distance: ${result.distance.toFixed(2)} km.`);
            } else {
                showError(`No path found between ${startNode} and ${endNode}.`);
            }
            setVisualizeButtonLoading(false, "Visualize Path");
        }, 100);
    });

    // --- HELPER AND VISUALIZATION FUNCTIONS ---
    function clearAll() {
        routeLayer.clearLayers();
        exploredLayer.clearLayers();
    }
    
    async function animateExploration(explored, finalPath) {
        const bounds = L.latLngBounds();
        Object.values(graph.nodes).forEach(node => bounds.extend([node.lat, node.lon]));
        map.fitBounds(bounds.pad(0.1));

        Object.entries(graph.nodes).forEach(([name, coords]) => {
            L.marker([coords.lat, coords.lon]).addTo(routeLayer).bindPopup(name);
        });

        for (const edge of explored) {
            const key = `${edge.from}-${edge.to}`;
            if (roadRouteCache.has(key)) {
                const segmentLatLngs = roadRouteCache.get(key).latlngs;
                L.polyline(segmentLatLngs, { color: '#9ca3af', weight: 3, opacity: 0.6, dashArray: '5, 5' }).addTo(exploredLayer);
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        drawFinalRoute(finalPath);
    }

    function drawFinalRoute(path) {
        for (let i = 0; i < path.length - 1; i++) {
            const from = path[i];
            const to = path[i+1];
            const key = `${from}-${to}`;
            
            if (roadRouteCache.has(key)) {
                const segmentLatLngs = roadRouteCache.get(key).latlngs;
                L.polyline(segmentLatLngs, { color: 'orange', weight: 6, opacity: 0.9 }).addTo(routeLayer);
            }
        }
    }

    function setVisualizeButtonLoading(isLoading, text) {
        visualizeBtn.disabled = isLoading;
        visualizeBtnText.textContent = text;
        visualizeBtnLoader.style.display = isLoading ? 'inline-block' : 'none';
    }

    function showError(message) {
        resultsDiv.innerHTML = `<p class="text-red-600 font-semibold">${message}</p>`;
    }

    function showSuccess(message) {
        resultsDiv.innerHTML = `<p class="text-green-700 font-semibold">${message}</p>`;
    }

    function populateCitySelectors() {
        const cities = Object.keys(graph.nodes).sort();
        cities.forEach(city => {
            const option1 = document.createElement('option');
            option1.value = city;
            option1.textContent = city;
            startNodeSelect.appendChild(option1);

            const option2 = document.createElement('option');
            option2.value = city;
            option2.textContent = city;
            endNodeSelect.appendChild(option2);
        });
        endNodeSelect.selectedIndex = 1;
    }

    // --- INITIAL SETUP ---
    populateCitySelectors();
    cacheAllRoadRoutes();
});