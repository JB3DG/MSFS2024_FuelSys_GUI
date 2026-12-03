# MSFS 2024 fuel system editor

Node editor for the modular `[FUEL_SYSTEM]` section of `flight_model.cfg`, in the style of the electrical, hydraulic and pneumatic editors.

Open https://jb3dg.github.io/MSFS2024_FuelSys_GUI/fuel_editor/index.html in Chrome or Edge (the File System Access API lets Save write straight back to the file).

- Tanks, pumps, valves, junctions, fuel selectors (junctions with `Option`s), engines, APU and burners drawn as ASME Y32.10 / ISO 1219 symbols; lines are `Line.N` with Source → Destination.
- Untouched lines of the cfg are written back byte for byte; the Changes tab shows the diff.
- The Issues tab checks the SDK rules: names, references, the two-line limit on anything but tanks and junctions, pump/valve DestinationLine, one-way lists, selector options, trigger conditions and effects, circuits, drop tanks, Version / fuel_type, and whether every engine has a fuel path with pressure.
- Trace fuel (T): fill or empty tanks, run pumps and engines, open or close valves, step selectors, and see where fuel (amber) and pump pressure (green) reach. It is a reachability check, not the sim's flow model.
