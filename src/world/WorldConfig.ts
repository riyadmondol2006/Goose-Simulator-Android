// The size of the world, in one place. The ground, the physics floor, and the walls that keep
// the goose and the humans inside all use these numbers. The map is a square centered on (0, 0).
export const WORLD_SIZE = 240; // meters, edge to edge

// How far from the center the goose and humans may walk. The rows of border trees stand just beyond
// this line (see Border.ts), so players meet a wall of trees instead of an invisible wall.
export const WORLD_LIMIT = WORLD_SIZE / 2 - 14;
