import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { expandVariants } from './component-variants.mjs'

const origin = 'http://127.0.0.1:4173'

// Playwright fulfills these requests from disk. No Storybook server or network access is needed.
export async function storyAsset(directory, requestUrl) {
  const url = new URL(requestUrl)
  if (url.origin !== origin) throw Error('External Storybook request')
  const filename = await realpath(join(directory, decodeURIComponent(url.pathname)))
  const path = relative(directory, filename)
  if (path === '..' || path.startsWith('../') || isAbsolute(path)) throw Error('Asset outside Storybook directory')
  return filename
}

// Runs in the story iframe. Every exported property is measured in CSS pixels.
function measure(element) {
  const css = getComputedStyle(element)
  const unsupported = message => { throw Error('Unsupported component: ' + message) }
  const pixels = value => {
    if (!/^-?[\d.]+px$/.test(value)) unsupported(value + ' is not a pixel measurement')
    return parseFloat(value)
  }
  const color = (value, allowAlpha = false) => {
    if (!CSS.supports('color', value)) unsupported('expected a solid color, found ' + value)
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    paint.fillStyle = allowAlpha ? 'rgb(from ' + value + ' r g b / 1)' : value
    paint.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
    if (a !== 255) unsupported('translucent paint ' + value)
    return '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')
  }
  // Chromium resolves relative color expressions to a single sRGB color and an alpha.
  const probe = document.createElement('span')
  probe.style.color = 'color(from ' + css.backgroundColor + ' srgb r g b / alpha)'
  element.append(probe)
  const resolved = getComputedStyle(probe).color
  probe.remove()
  const alpha = resolved.match(/\/\s*([0-9.]+)\s*\)$/)
  const fillOpacity = alpha ? Number(alpha[1]) : 1
  const rect = element.getBoundingClientRect()
  if (!['flex', 'inline-flex'].includes(css.display) || css.flexDirection !== 'row' ||
      css.alignItems !== 'center' || css.justifyContent !== 'center' || css.direction !== 'ltr') {
    unsupported('expected a horizontally centered row')
  }
  if (css.backgroundImage !== 'none' || css.boxShadow !== 'none' ||
      css.transform !== 'none' || css.filter !== 'none' ||
      ['Top', 'Bottom', 'Right', 'Left'].some(side => pixels(css['border' + side + 'Width']) > 0)) {
    unsupported('decorations, transforms or borders')
  }
  if (css.paddingLeft !== css.paddingRight || css.paddingTop !== css.paddingBottom) unsupported('asymmetric padding')
  const radius = css.borderTopLeftRadius
  if ([css.borderBottomLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius].some(r => r !== radius)) {
    unsupported('unequal corners')
  }
  const children = [...element.childNodes].filter(n => n.nodeType === Node.ELEMENT_NODE ||
    (n.nodeType === Node.TEXT_NODE && n.textContent.trim()))
  const labels = children.filter(n => n.nodeType === Node.TEXT_NODE)
  if (labels.length !== 1 || children.length > 2) unsupported('expected one direct text label with at most one SVG')
  const label = labels[0].textContent.trim().replace(/\s+/g, ' ')
  if (css.textTransform !== 'none' || !['normal', '0px'].includes(css.letterSpacing)) unsupported('styled label spacing or case')
  const ink = color(css.color)
  const graphic = children.find(n => n !== labels[0])
  let icon = null
  if (graphic) {
    if (!(graphic instanceof SVGSVGElement) || !graphic.hasAttribute('viewBox')) unsupported('expected an inline SVG with viewBox')
    const iconStyle = getComputedStyle(graphic)
    if (iconStyle.transform !== 'none' || iconStyle.opacity !== '1' || iconStyle.filter !== 'none' ||
        iconStyle.clipPath !== 'none' || iconStyle.maskImage !== 'none') unsupported('SVG root effects or transforms')
    const box = graphic.getBoundingClientRect()
    if (!(box.width > 0 && box.height > 0)) unsupported('invisible icon')
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('width', String(box.width))
    svg.setAttribute('height', String(box.height))
    svg.setAttribute('viewBox', graphic.getAttribute('viewBox'))
    if (graphic.hasAttribute('preserveAspectRatio')) svg.setAttribute('preserveAspectRatio', graphic.getAttribute('preserveAspectRatio'))
    const geometry = {
      path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'],
      line: ['x1', 'y1', 'x2', 'y2'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
      polygon: ['points'], polyline: ['points'],
    }
    for (const shape of graphic.children) {
      const attrs = Object.hasOwn(geometry, shape.localName) && geometry[shape.localName]
      if (!attrs || shape.children.length) unsupported('expected flat SVG paths and shapes')
      const style = getComputedStyle(shape)
      if (style.transform !== 'none' || style.opacity !== '1' || style.fillOpacity !== '1' || style.strokeOpacity !== '1' ||
          style.display === 'none' || style.visibility !== 'visible' || style.vectorEffect !== 'none' ||
          style.markerStart !== 'none' || style.markerMid !== 'none' || style.markerEnd !== 'none' ||
          style.strokeDasharray !== 'none' || style.clipPath !== 'none' || style.filter !== 'none' || style.maskImage !== 'none') {
        unsupported('SVG effects, transforms or dashes')
      }
      const copy = document.createElementNS(ns, shape.localName)
      for (const attr of attrs) if (shape.hasAttribute(attr)) copy.setAttribute(attr, shape.getAttribute(attr))
      for (const prop of ['fill', 'stroke']) {
        const value = style[prop] === 'none' ? 'none' : color(style[prop])
        if (value !== 'none' && value !== ink) unsupported('expected a monochrome icon using the label color')
        copy.setAttribute(prop, value)
      }
      copy.setAttribute('stroke-width', String(pixels(style.strokeWidth)))
      copy.setAttribute('stroke-linecap', style.strokeLinecap)
      copy.setAttribute('stroke-linejoin', style.strokeLinejoin)
      copy.setAttribute('fill-rule', style.fillRule)
      svg.append(copy)
    }
    if (!svg.children.length) unsupported('empty SVG')
    icon = { svg: new XMLSerializer().serializeToString(svg), width: box.width, height: box.height,
      position: children[0] === graphic ? 'leading' : 'trailing', optional: false }
  }
  return {
    label, width: rect.width, height: rect.height, fontSize: pixels(css.fontSize), lineHeight: pixels(css.lineHeight),
    padX: pixels(css.paddingLeft), padY: pixels(css.paddingTop), gap: pixels(css.columnGap), radius: pixels(radius),
    fill: color(css.backgroundColor, true), fillOpacity, opacity: Number(css.opacity), ink, icon,
  }
}

export function withOptionalIcon(base, alternate) {
  if (base.icon || !alternate.icon) throw Error('An optional icon needs an icon-free base story and an icon in the alternate story')
  for (const field of Object.keys(base).filter(key => !['width', 'icon'].includes(key))) {
    if (base[field] !== alternate[field]) throw Error('Optional icon story changes ' + field)
  }
  if (Math.abs(alternate.width - base.width - alternate.icon.width - base.gap) > 0.1) {
    throw Error('Optional icon story width must grow by the icon width and gap')
  }
  return { ...base, icon: { ...alternate.icon, optional: true } }
}

// Inspect the face actually used to paint the label. A CSS stack may silently fall back
// on a machine without the design font, changing both the width and the Figma face.
export function verifyRenderedFont(font, faces) {
  const compact = text => text.toLowerCase().replace(/[^a-z0-9]/g, '')
  const family = compact(font.family)
  const style = compact(font.style)
  const expected = new Set([family + style])
  if (['regular', 'normal', 'book', 'roman'].includes(style)) expected.add(family)
  if (faces.length !== 1 || compact(faces[0].familyName) !== family || !expected.has(compact(faces[0].postScriptName))) {
    throw Error('Expected ' + font.family + ' ' + font.style + ', browser rendered ' +
      (faces.map(face => face.postScriptName).join(', ') || 'no glyphs'))
  }
}

async function verifyLabelFace(page, selector, font) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { root } = await session.send('DOM.getDocument')
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#storybook-root ' + selector })
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId })
    verifyRenderedFont(font, fonts.filter(face => face.glyphCount))
  } finally { await session.detach() }
}

export async function captureComponents(projectRoot, profile) {
  const directory = await realpath(resolve(projectRoot, profile.storybookDir))
  const { entries } = JSON.parse(await readFile(await storyAsset(directory, origin + '/index.json'), 'utf8'))
  const require = createRequire(resolve(projectRoot, 'package.json'))
  let playwright
  try { playwright = require.resolve('@playwright/test') }
  catch { playwright = require.resolve('playwright') }
  const { chromium } = require(playwright)
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', colorScheme: 'light', reducedMotion: 'reduce' })
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.route('**/*', async route => {
      let path
      try { path = await storyAsset(directory, route.request().url()) }
      catch { return route.abort() }
      await route.fulfill({ path })
    })
    const readStory = async (id, spec, entry) => {
      if (entries?.[id]?.type !== 'story') throw Error('Story missing from built index: ' + id)
      const page = await context.newPage()
      try {
        const query = new URLSearchParams({ id, viewMode: 'story', globals: (profile.themeGlobal ?? 'theme') + ':' + (entry.theme || 'light'), autoplay: '0' })
        if (entry.args) query.set('args', entry.args)
        await page.goto(origin + '/iframe.html?' + query)
        const target = page.locator('#storybook-root').locator(spec.selector)
        await target.waitFor({ state: 'visible', timeout: 15000 })
        await page.evaluate(async () => {
          await document.fonts.ready
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        if (entry.interaction === 'hover') await target.hover()
        if (entry.cssSelector) {
          await target.evaluate((element, selector) => {
            if (!element.matches(selector)) throw Error('Rendered story does not match the application selector ' + selector)
          }, entry.cssSelector)
        }
        await target.evaluate(async element => {
          // Flush style after moving the real pointer, then wait for finite CSS transitions.
          getComputedStyle(element).backgroundColor
          await Promise.all(element.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))
        })
        await verifyLabelFace(page, spec.selector, spec.font)
        return await target.evaluate(measure)
      } catch (error) {
        throw Error('Capture failed for ' + id + ': ' + error.message, { cause: error })
      } finally { await page.close() }
    }
    const models = []
    for (const spec of profile.components) {
      for (const entry of expandVariants(spec)) {
        const base = await readStory(spec.storyId, spec, entry)
        const model = spec.iconStoryId ? withOptionalIcon(base, await readStory(spec.iconStoryId, spec, entry)) : base
        models.push({ ...entry, font: spec.font, ...model })
      }
    }
    return models
  } finally { await browser.close() }
}
