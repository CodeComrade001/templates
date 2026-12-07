import type { FastifyInstance } from 'fastify';
import type { Resolver } from '../../core/container.js';

/** Extend the API without touching the template: a Fastify plugin-style function with access to services. */
export type RouteRegistrar = (app: FastifyInstance, services: Resolver) => void | Promise<void>;

export interface ServerTransportOptions {
  /** Registered after the built-in routes and before the 404/error handlers are used. */
  routes?: RouteRegistrar[];
  /** Skip the template's example routes (users, files, workers) and register only yours. Default true. */
  includeDefaultRoutes?: boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** The shared DI container (read-only view). */
    services: Resolver;
  }
}
