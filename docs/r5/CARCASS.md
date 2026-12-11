# R5h — series carcass coupling prototype

R5g passed 72 scenarios, 79,296 steps, no positive energy residual on tested paths. The prior failed stationary assertion was separated into a bounded one-step stopping transition and subsequent stationary holding; no weakening-model change.

R5h connects a massless two-axis Kelvin-Voigt carcass to the brush (either R5e or R5g). Let relative slip s=(R omega-Vx,-Vy), carcass displacement q, interface slip s_b=s-qdot. Solve F_brush=Kq+C qdot at the end of the step, with q_new=q_old+dt qdot. Trials restore brush states; the converged trial alone is committed. Check E_new-E_old+dt*C*qdot² <= dt*F·s, fixed stiffness and specified kinematics. This is a simplified series compliance, not a full flexible belt or sidewall model. It adds neither a steering torque nor a prescribed recovery path.

Kx=180 kN/m, Ky=140 kN/m, Cx=Cy=5 kNs/m, 16 patch cells and stiffness sensitivity factor two are provisional. The underrelaxed fixed-point solve has a strict residual threshold and fails explicitly if not converged. No claim of convergence for arbitrary parameters, or browser speed suitability; iteration count is logged. Measured relaxation lengths, temperature/camber/load coupling, wheel/body dynamics, SAT and runtime budget remain open. The combined model uses research code only; public gameplay unchanged. 
