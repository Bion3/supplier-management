# Map prospecting location lookup

Click the map to set the exact radius centre. The country comes from the existing simplified world boundary layer; the city is the nearest listed populated place within 45 km, restricted to that country. When several towns are nearby, the operator can choose a city. The city label is not a verified municipal boundary and never moves the search centre. No suitable city, uncertain country, sea or missing assets: no collection starts and the operator can reselect or use a preset. Choosing a point only filters existing leads; external collection still requires its own button.

## Sources and rebuild

- Country polygons: existing CRM world map (simplified); no new external requests.
- City coordinates/names and first-level administrative names: [GeoNames official export](https://download.geonames.org/export/dump/), downloaded 2026-12-19. Data licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); credit [GeoNames](https://www.geonames.org/). The version here selects a subset, rounds coordinates and reorganizes records into four files. Approximate nearby-city labels are not addresses.
- Given `cities1000.zip` and `admin1CodesASCII.txt`, run `python scripts/build-lead-map-places.py cities1000.zip admin1CodesASCII.txt`. For a new release update the file version in both the generator and client so cached data stays coherent. The client fetches only the country boundary file and one regional city file on first selection.
