// The five-second return belongs to this finish, not to a later attempt.
// Respawn and quick start both reset Timing.finished, retaining lastLap for the HUD.
export function sprintReturnDue(timing, t) {
  return timing.finished && !timing.lapActive && timing.lastLap != null
    && t >= timing.lapStartT + timing.lastLap.time + 5;
}
