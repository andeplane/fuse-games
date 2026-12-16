export const drivingGuide = {
  goal: "Cross the finish line first after four laps. Lift off the gas for tight corners and spend nitro on the straights. Collect cash and spend your prize in the speed shop between races.",
  controls: [
    { keys: "A / ←", action: "Steer left" },
    { keys: "D / →", action: "Steer right" },
    { keys: "W / ↑", action: "Hold to accelerate, release to coast" },
    { keys: "Shift / Space", action: "Use nitro" },
  ],
  touchControls: [
    { keys: "◀ / ▶", action: "Steer while holding GAS" },
    { keys: "GAS", action: "Hold to accelerate, release to coast" },
    { keys: "NITRO", action: "Use nitro" },
  ],
};

export const battleGuide = {
  ...drivingGuide,
  controls: [
    ...drivingGuide.controls,
    { keys: "E", action: "Use your Battle item" },
  ],
  touchControls: [
    ...drivingGuide.touchControls,
    { keys: "ITEM", action: "Use your Battle item" },
  ],
};
