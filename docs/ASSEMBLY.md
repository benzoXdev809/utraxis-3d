# Build a model

[Home](../README.md) · [Demo projects](../examples/README.md)

## Put parts together

1. Open **Shapes and Holes**. Add a cube, a cylinder, a tube, an arch, a dome, a gear, a twist or another shape. A drawing or a text can be a solid too.
2. Select the part in the scene or in the list. Set its position and its size in millimetres. X goes right, Y goes back, Z goes up. The handles move, turn and resize. The Front, Top and Right views help to place it.
3. Under **Assembly**, choose a **Reference part**. **Center XY** lines the centers up. **Stack** centers the part and puts its bounding box on the one of the reference. For round or tilted parts, finish with the Z position.
4. Press **Link** to move and turn parts together. When the two parts belong to two groups, the groups become one. **Unlink** frees the active part. Resizing stays individual.
5. Use **Hole** to dig a shape, or **Dig a hole through it** to add a cutting cylinder. A hole dug in a linked part joins its group and follows it.
6. Under **Repeat**, make copies on a line (count and step in X, Y, Z) or around a circle. The whole group is copied, and the copies stay linked. A construction can have 1,500 parts.
7. Save the project with `Ctrl+S` or **Settings → Project**. Open the JSON again to find the sizes, positions and links. Undo and redo work at every step.

## Gears

Two gears mesh when they have the same **module**: the outer diameter divided by the number of teeth plus two. A 44 mm gear with 20 teeth has a module of 2. Put the centers at *module × (teeth of one + teeth of the other) ÷ 2*. The editor does not turn the mechanism. For a printed part that has to turn, leave some play and try it.

## Show the construction

- **Exploded view** moves the parts away from the center, from 0 to 200%. The handles are hidden meanwhile.
- **Animation and effects → Builds itself** brings the parts from bottom to top in 12 seconds, then starts again. Painting, mosaic, bending and copies of the whole shape pause it: the construction then turns in one piece.
- **Animation and effects → Flat to 3D** shows the front of the construction as a flat picture, then gives it its thickness.
- **Studio rendering** adds the shadows of the model on itself and on the floor. The picture gets finer as soon as nothing moves.

All of this is only for the eyes. A 3D file always holds the assembled construction, in its sizes.

## Export

- **3MF** keeps the units, the colors and the chosen size. Open it in a slicer to look at supports and loose parts.
- **STL** holds the shape without its colors. The dialog sets the length of its longest side.
- **GLB** holds the mesh, its colors and its material in real size: in metres, as this format asks. **OBJ** and **PLY** are in millimetres. The construction always stands upright, whatever the view was.
- **PNG** takes the scene as you see it. Use the camera button for a presentation picture.

Groups are for editing. A 3D file holds the result of the operations on the solids, so join the JSON when somebody has to change the parts. The placing commands work on bounding boxes: they know nothing about mechanical constraints, fits or collisions between all the parts.
