import { JOBS } from "../../src/game/data/jobs.js";
import { type Viewer } from "../../src/app/presenter.js";

/** Ada's phone in an online room she created. */
export const ADA: Viewer = {
  me: "a",
  host: true,
  solo: false,
  display: false,
  shared: false,
};

export const BO: Viewer = { ...ADA, me: "b", host: false };

export const TV: Viewer = { ...ADA, me: "tv", host: false, display: true };

export const COOK = JOBS.findIndex((job) => job.title === "Line Cook");
