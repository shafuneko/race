# Tsukuba Circuit Course 1000

The normal clockwise four-wheel course is separate from the existing Tsukuba layout.
The game centerline is approximately 1,025 m versus the organizer's 1,039 m;
it is a map-based approximation, not a survey. Road width, timing/grid positions,
curbs, runoff and scenery are simplified. Elevation comes from a smoothed terrain
model; banking is not surveyed.

- Centerline: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
  [Way 264443876](https://www.openstreetmap.org/way/264443876) and
  [way 264443879](https://www.openstreetmap.org/way/264443879), both revision 4,
  joined at their shared shortcut endpoints. [Way 1577050083](https://www.openstreetmap.org/way/1577050083)
  is a pit-lane reference, not a drivable part of the game layout.
- Elevation: [Geospatial Information Authority of Japan elevation tiles](https://maps.gsi.go.jp/development/ichiran.html),
  processed using the existing circuit generator.
- References: [Circuit operator's guide](https://www.tsukuba-circuit.jp/guide/course-spec.html)
  and [normal direction](https://www.tsukuba-circuit.jp/more-info/pdf/1000drift.pdf);
  [race organizer's specifications](https://www.piston-kun.com/about/course/).

Regenerate from the repository root with Python 3, NumPy, SciPy and Pillow:
`python pipeline/courses/tsukuba1000.py /path/to/course-cache`. It writes the
checked-in course JSON; running the game or building it does not require the map
services or cache.
