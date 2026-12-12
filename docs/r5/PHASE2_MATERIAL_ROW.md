# Persistent material quadrature and the F5 transport comparison

This is a single-row experiment, separate from the 17-velocity solver. It accepts prescribed longitudinal transport and spatially uniform slip in two tangent directions. It does not model lateral advection, spin gradients, changes of footprint, or evolution of the road frame. The vehicle reference still uses the fixed-grid brush.

## Motivation and construction

The fixed-grid method loses elastic storage each time it projects a translated yield front onto a linear field. It also averages the two memory variables in each cell. Holding nx fixed while decreasing dt repeats those operations more often. This can improve the temporal solution of a material ODE and degrade agreement with a continuum history at the same time.

For nx=n, one ensemble has n material points with unit total weight. Coordinates in the footprint are (i+u)/n, i=0…n−1, where u is the current fraction of a longitudinal cell. The label carries traction, w and z. Translate u by V dt n/L, splitting at each face. Transfer the state by permutation at a crossing. The departing point has zero capacity, a fresh point enters with zero traction and recovered memories. A point ending a step exactly on a boundary leaves only if the next motion takes it out. At rest keep the same labels. Compute any exported storage from the departing state. No reconstruction, position snapping or compensating force is needed.

With the linear face profile Pᵢ from PHASE2_PRESSURE_FACES, the sum over labels of (1−u)Pᵢ+uPᵢ₊₁ equals n at every phase because both boundary values vanish and the profile is normalized. Each visit uses the affine capacity chord and energy identity already tested in the path solver. Its bound is no larger than the interpolated unweakened pressure. Thus a positive weighted combination of these ensembles satisfies the whole-row force bound μN. The comparison uses two Gauss initial phases 1/2 ± 1/√12 with equal weights. Each keeps a distinct history. This doubles the number of scalar memory pairs per pressure cell relative to the projected field. The Gauss rule is applied only at initialization. It does not guarantee exact quadrature of later yield fronts.

## Independent checks

Node v24.24.0. Run from the repository root.

- `node test/r6-material-row.mjs` tests 2010 steps, including exact edge reversal, transfer of individual labels, fast traversals, unload at rest, age of an elastic bristle, and seeded oblique loading with 2, 7, 16 and 32 cells. 253196 label visits and 9569 exits. Largest energy residual 1.51e−12 J, maximum pressure normalization error 6.67e−16. No positive capacity excess or negative dissipation observed. Exported storage was zero.
- `node test/r6-brush-faces.mjs` compares with the continuous no-weakening parabolic solution for 3000/1000 N. At nx=32 the material result was .000263769 J below .783541683 J of plastic work (absolute relative error .0337%). Maximum error in 2 ms mean force .278186 N. Release .000033193 J versus .000101123 J, still spatially under-resolved. Time partitions of 8 through 512 steps over 16 ms changed plastic work by at most 1.45e−15 J and window forces by 1.14e−12 N. The exact-in-time result is conditional on the scalar affine law on each visit.
- `node test/r6-memory-transport.mjs` tests the two-stage hypothesis with the lower-load tA schedule, 1500/600 N. For the fine results below run `node test/r6-memory-transport.mjs fine`. Neither mode reads any external test logs. The independent solver starts with labels on the initial footprint and integrates additional inflow labels weighted by |V| dt/L. It splits the label integral at changes of residence, evaluates a continuous parabola, separates load jumps and advances the memory equations with a midpoint predictor and scalar stress bounds. It does not use the implementation's segment return. At M=512/1024/2048/4096 the reference microstep limits were 1/.5/.25/.125 microseconds. Finest calculation 1271650488 individual label steps. The last two references differed by at most .00004967 N in window force and 5.99e−8 J in plastic work. These differences are sensitivity measurements, not rigorous error bounds.

## Results with weakening

The finest independent calculation gave plastic work .694503926 J, release .017154063 J, final storage .118499167 J, mean z=.995506912 and mean w=.976847113. Across spatial, temporal and joint refinement the 19 comparisons used 2288 macroscopic steps per method. The persistent solver used 999696 label visits with maximum energy residual 4.09e−15 J and no detected capacity violation. Force errors below are maxima over the eight 2 ms windows.

| nx | dt ms | Fixed-grid force error N | Persistent force error N | Fixed-grid plastic error J | Persistent plastic error J |
|---:|---:|---:|---:|---:|---:|
| 8 | .125 | 10.8290 | 6.32065 | −.028500 | +.002192 |
| 32 | .125 | .677288 | .293062 | −.001542 | −.0001693 |
| 32 | .03125 | .797304 | .223288 | −.003909 | −.0001557 |
| 256 | .125 | .045798 | .028769 | −.00001205 | −.00000804 |
| 256 | .0625 | .053475 | .023190 | −.00001220 | −.00000575 |

At nx=32, .125 ms, the mean state errors were +.000578 in z and +.000601 in w with the persistent method. Spatial and joint refinement reduce the final force errors but the sequence of mean state errors is irregular. With **one** phase instead of two, changing just its initial location among .125, .375, .5, .625, .875 gave force errors .357 to 1.319 N. This is a remaining spatial sensitivity.

To isolate time dependence, keep both initial phases and the same pressure interpolation at 32 cells. Against an 8192-step solution on those identical labels, maximum window force differences fell from .13100 N at 64 steps to .004883 N at 2048 steps and mean z differences from .000720 to .0000221. This checks time integration at fixed quadrature. It does not remove the phase error against the continuum.

## Decision

The no-weakening result isolates the cost of repeated remaps. Persistence also improves selected two-stage cases, but the comparison changes both the reconstruction and the number of stored memories. The evidence is insufficient to select a tire law. Before vehicle integration, independently review the continuous instability, rotating-patch area and pressure weights, the treatment of grazing boundaries, and the signed shaft work at reversal. A row-wise translation cannot transport a rotating two-dimensional patch without further derivation.
