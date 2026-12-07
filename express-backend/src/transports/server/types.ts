import type { Express } from 'express';
import type { Resolver } from '../../core/container.js';

/** Extend the API without touching the template: mount your own routers/middleware. */
export type RouteRegistrar = (app: Express, services: Resolver) => void | Promise<void>;

export interface ServerTransportOptions {
  /** Mounted after the built-in routes and before the 404/error handlers. */
  routes?: RouteRegistrar[];
  /** Skip the template's example routes (users, files, workers) and register only yours. Default true. */
  includeDefaultRoutes?: boolean;
}
