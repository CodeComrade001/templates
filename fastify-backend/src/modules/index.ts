import type { AppModule } from '../core/module.js';
import { filesModule } from './files/files.module.js';
import { notificationsModule } from './notifications/notifications.module.js';
import { usersModule } from './users/users.module.js';

export { usersModule, filesModule, notificationsModule };
export * from './users/index.js';
export * from './files/files.module.js';
export * from './files/file.service.js';

/** The modules the template ships with. Replace/extend with your own. */
export const defaultModules: AppModule[] = [usersModule, filesModule, notificationsModule];
