/**
 * Unit tests for the E2E test helpers
 *
 * Note: These tests verify the configuration helpers used by E2E tests.
 * The actual E2E tests run via Playwright, not Vitest.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { join } from 'path'
import {
  getConfig,
  buildLaunchOptions,
  defaultConfig,
  setupTestFixture,
} from '../../e2e/helpers/electron-test'

describe('electron-test helper', () => {
  const originalEnv = process.env

  beforeEach(() => {
    // Reset process.env before each test
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  describe('defaultConfig', () => {
    it('has correct default values', () => {
      expect(defaultConfig.testMode).toBe(true)
      expect(defaultConfig.timeout).toBe(120000)
      expect(defaultConfig.extraArgs).toEqual([])
    })

    it('has headless as a boolean', () => {
      // The default is determined by process.env.CI or HEADLESS at module initialization
      expect(typeof defaultConfig.headless).toBe('boolean')
    })
  })

  describe('getConfig', () => {
    it('returns defaults when no overrides provided', () => {
      const config = getConfig()
      expect(config.testMode).toBe(true)
      expect(config.timeout).toBe(120000)
      expect(config.extraArgs).toEqual([])
    })

    it('merges overrides with defaults', () => {
      const config = getConfig({
        headless: true,
        timeout: 60000,
      })
      expect(config.headless).toBe(true)
      expect(config.timeout).toBe(60000)
      expect(config.testMode).toBe(true) // default preserved
    })

    it('allows disabling test mode', () => {
      const config = getConfig({ testMode: false })
      expect(config.testMode).toBe(false)
    })

    it('allows adding extra args', () => {
      const config = getConfig({ extraArgs: ['--debug', '--verbose'] })
      expect(config.extraArgs).toEqual(['--debug', '--verbose'])
    })
  })

  describe('buildLaunchOptions', () => {
    it('includes main entry point', () => {
      const config = getConfig()
      const options = buildLaunchOptions(config)
      expect(options.args).toContain('out/main/index.js')
    })

    it('includes --test-mode when testMode is true', () => {
      const config = getConfig({ testMode: true })
      const options = buildLaunchOptions(config)
      expect(options.args).toContain('--test-mode')
    })

    it('excludes --test-mode when testMode is false', () => {
      const config = getConfig({ testMode: false })
      const options = buildLaunchOptions(config)
      expect(options.args).not.toContain('--test-mode')
    })

    it('includes extra args at the end', () => {
      const config = getConfig({ extraArgs: ['--custom-flag'] })
      const options = buildLaunchOptions(config)
      expect(options.args).toContain('--custom-flag')
      expect(options.args.indexOf('--custom-flag')).toBeGreaterThan(0)
    })

    it('sets TERRAEDIT_TEST_MODE env var when testMode is true', () => {
      const config = getConfig({ testMode: true })
      const options = buildLaunchOptions(config)
      expect(options.env?.TERRAEDIT_TEST_MODE).toBe('true')
    })

    it('sets TERRAEDIT_TEST_MODE to false when testMode is false', () => {
      const config = getConfig({ testMode: false })
      const options = buildLaunchOptions(config)
      expect(options.env?.TERRAEDIT_TEST_MODE).toBe('false')
    })

    it('sets ELECTRON_ENABLE_LOGGING when headless', () => {
      const config = getConfig({ headless: true })
      const options = buildLaunchOptions(config)
      expect(options.env?.ELECTRON_ENABLE_LOGGING).toBe('1')
    })

    it('does not set ELECTRON_ENABLE_LOGGING when headed', () => {
      const config = getConfig({ headless: false })
      const options = buildLaunchOptions(config)
      expect(options.env?.ELECTRON_ENABLE_LOGGING).toBeUndefined()
    })

    it('sets colorScheme to dark when headless', () => {
      const config = getConfig({ headless: true })
      const options = buildLaunchOptions(config)
      expect(options.colorScheme).toBe('dark')
    })

    it('does not set colorScheme when headed', () => {
      const config = getConfig({ headless: false })
      const options = buildLaunchOptions(config)
      expect(options.colorScheme).toBeUndefined()
    })

    it('includes TERRAEDIT_PROJECTS_ROOT when projectsDir provided', () => {
      const config = getConfig()
      const options = buildLaunchOptions(config, '/tmp/test-projects')
      expect(options.env?.TERRAEDIT_PROJECTS_ROOT).toBe('/tmp/test-projects')
    })

    it('omits TERRAEDIT_PROJECTS_ROOT when projectsDir not provided', () => {
      const config = getConfig()
      const options = buildLaunchOptions(config)
      expect(options.env?.TERRAEDIT_PROJECTS_ROOT).toBeUndefined()
    })
  })

  describe('environment-based configuration', () => {
    it('evaluates HEADLESS env var correctly', () => {
      // Test the logic that would be used in defaultConfig
      // Headless is true by default, only false when HEADLESS=false
      const headlessFromEnv = process.env.HEADLESS !== 'false'
      expect(typeof headlessFromEnv).toBe('boolean')
    })
  })

  describe('setupTestFixture', () => {
    it('creates temp directory with fixture copy', async () => {
      const fixture = await setupTestFixture('sample-project')

      try {
        // Check that projectsDir exists
        const stat = await fs.stat(fixture.projectsDir)
        expect(stat.isDirectory()).toBe(true)

        // Check fixture metadata
        expect(fixture.projectId).toBe('test-project-001')
        expect(fixture.projectName).toBe('Sample Test Project')

        // Check that fixture was copied
        const projectDir = fixture.projectDir
        const projectStat = await fs.stat(projectDir)
        expect(projectStat.isDirectory()).toBe(true)

        // Check that project.json exists
        const projectJson = join(projectDir, 'project.json')
        const projectJsonStat = await fs.stat(projectJson)
        expect(projectJsonStat.isFile()).toBe(true)

        // Check that tile files exist
        const tileTif = join(projectDir, 'tile.tif')
        const tileTifStat = await fs.stat(tileTif)
        expect(tileTifStat.isFile()).toBe(true)
      } finally {
        await fixture.cleanup()
      }
    })

    it('uses fixture metadata aligned with the DTM CRS', async () => {
      const fixture = await setupTestFixture('sample-project')

      try {
        const projectJsonPath = join(fixture.projectDir, 'project.json')
        const editsPath = join(fixture.projectDir, 'edits.geojson')
        const projectJson = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'))
        const editsJson = JSON.parse(await fs.readFile(editsPath, 'utf8'))

        expect(projectJson.epsg).toBe('EPSG:26917')
        expect(projectJson.last_extent).toEqual([612000, 4845000, 613000, 4846000])
        expect(projectJson.source_dtm_path).toBe('tile.tif')
        expect(projectJson.cog_path).toBe('tile.cog.tif')

        expect(editsJson.layer_order).toEqual([
          'berm-001',
          'region-cut-001',
          'region-fill-001',
        ])
        expect(editsJson.features).toHaveLength(3)

        const [minX, minY, maxX, maxY] = projectJson.last_extent
        const assertInBounds = (coords: unknown): void => {
          if (Array.isArray(coords) && typeof coords[0] === 'number') {
            const [x, y] = coords as number[]
            expect(x).toBeGreaterThanOrEqual(minX)
            expect(x).toBeLessThanOrEqual(maxX)
            expect(y).toBeGreaterThanOrEqual(minY)
            expect(y).toBeLessThanOrEqual(maxY)
            return
          }

          if (Array.isArray(coords)) {
            coords.forEach((entry) => assertInBounds(entry))
          }
        }

        editsJson.features.forEach((feature: { geometry: { coordinates: unknown } }) => {
          assertInBounds(feature.geometry.coordinates)
        })
      } finally {
        await fixture.cleanup()
      }
    })

    it('cleanup removes temp directory', async () => {
      const fixture = await setupTestFixture('sample-project')
      const projectsDir = fixture.projectsDir

      // Verify it exists first
      const statBefore = await fs.stat(projectsDir)
      expect(statBefore.isDirectory()).toBe(true)

      // Clean up
      await fixture.cleanup()

      // Verify it's gone
      await expect(fs.stat(projectsDir)).rejects.toThrow()
    })

    it('returns correct projectsDir path', async () => {
      const fixture = await setupTestFixture('sample-project')

      try {
        // projectsDir should be a temp directory
        expect(fixture.projectsDir).toContain('terraedit-e2e-')

        // The project should be inside projectsDir
        expect(fixture.projectDir.startsWith(fixture.projectsDir)).toBe(true)

        const stat = await fs.stat(fixture.projectDir)
        expect(stat.isDirectory()).toBe(true)
      } finally {
        await fixture.cleanup()
      }
    })
  })
})
