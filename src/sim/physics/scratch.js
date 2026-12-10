// Shared scratch vectors: preserve legacy allocation and execution order. Not reentrant.
import { V3 } from '../dmath.js';
export const G = 9.81;
export const tmpA = new V3(), tmpB = new V3(), tmpC = new V3(), tmpD = new V3();
