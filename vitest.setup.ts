// Initialize Angular testing environment for Vitest.
// Must be imported before any Angular code runs.
import '@angular/compiler';
import { beforeEach } from 'vitest';
import { getTestBed } from '@angular/core/testing';
import {
  BrowserDynamicTestingModule,
  platformBrowserDynamicTesting,
} from '@angular/platform-browser-dynamic/testing';
import { resolveTestComponentResources } from './tests/unit/component-source.helper';

getTestBed().initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting(), {
  teardown: { destroyAfterEach: true },
});

// Templates/stylesheets extracted to templateUrl/styleUrl are fetched through
// Angular's JIT resource queue; resolve them from disk before each test.
beforeEach(async () => {
  await resolveTestComponentResources();
});
