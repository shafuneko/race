// Read each sponsor from the course-facing side, not as if both walls face the
// same direction. Keep the concrete UV orientation and all geometry intact.
export function barrierSignU(along, side, concrete = false) {
  return (concrete ? 1 : side) * along;
}
