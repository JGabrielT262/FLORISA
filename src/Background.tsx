import { Float, PerformanceMonitor, Sparkles } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Capacitor } from '@capacitor/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useReducedMotion } from './lib'
import { MOBILE_BUILD } from './mobile'

/* Cristal iridiscente: centro casi transparente, borde de color tornasol y brillos */
const glassVertex = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vP = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const glassFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTint;
  uniform float uBack;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;

  vec3 iris(float t) {
    return 0.5 + 0.5 * cos(6.2831 * (t + vec3(0.0, 0.33, 0.67)));
  }

  void main() {
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 v = normalize(vV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.2);

    // tornasol suave (pastel) que se mueve con el ángulo y el tiempo
    vec3 film = iris(fres * 1.3 + vP.y * 0.08 + uTime * 0.03);
    film = mix(vec3(1.0), film, 0.55);
    vec3 col = mix(uTint, film, 0.35 + fres * 0.55);

    // brillos especulares de dos luces
    vec3 l1 = normalize(vec3(-0.5, 0.8, 0.6));
    vec3 l2 = normalize(vec3(0.7, -0.2, 0.7));
    float s1 = pow(max(dot(reflect(-l1, n), v), 0.0), 60.0);
    float s2 = pow(max(dot(reflect(-l2, n), v), 0.0), 24.0) * 0.45;
    col += vec3(1.0) * (s1 + s2);

    float alpha = 0.07 + fres * 0.62 + (s1 + s2) * 0.9;
    alpha *= uBack;
    gl_FragColor = vec4(min(col, vec3(1.0)), clamp(alpha, 0.0, 0.95));
  }
`

/* Nebulosa / aurora animada con ruido fbm — es lo que el cristal refracta */
const auroraVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const auroraFragment = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uIntensity;
  uniform vec3 uA;
  uniform vec3 uB;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return v;
  }

  void main() {
    vec2 uv = vUv;
    vec2 p = uv * vec2(2.6, 1.7) + uMouse * 0.12;
    float t = uTime * 0.04;

    vec2 q = vec2(fbm(p + t), fbm(p - t + 4.3));
    vec2 r = vec2(fbm(p + 2.4 * q + vec2(1.7, 9.2) + t * 1.3), fbm(p + 2.4 * q + vec2(8.3, 2.8) - t));
    float n = fbm(p + 2.8 * r);

    vec3 cream = vec3(1.0, 0.96, 0.95);
    vec3 lilac = vec3(0.9, 0.86, 1.0);
    vec3 col = mix(cream, lilac, smoothstep(0.2, 0.9, n));
    col = mix(col, uA, smoothstep(0.35, 0.95, r.x * n * 1.8) * 0.75);
    col = mix(col, uB, smoothstep(0.35, 0.95, q.y * n * 1.9) * 0.65);
    col = mix(col, vec3(0.8, 0.9, 1.0), smoothstep(0.5, 1.0, q.x * r.y * 2.1) * 0.35);
    col = mix(col, vec3(1.0, 0.85, 0.72), smoothstep(0.5, 1.0, r.y * q.x * 2.0) * 0.35);

    // velos de luz
    float band = smoothstep(0.0, 0.4, sin((uv.x + n * 0.7) * 5.0 + uTime * 0.2) * 0.5 + 0.5 - abs(uv.y - 0.6) * 1.8);
    col = mix(col, vec3(1.0), band * 0.18);

    // brillo suave en los bordes (nunca oscuro)
    float v = smoothstep(1.2, 0.2, length((uv - 0.5) * vec2(1.3, 1.0)));
    col = mix(vec3(1.0, 0.95, 0.97), col, mix(0.85, 1.0, v));
    // sin grises: mantener el color siempre luminoso y algo saturado
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(l), col, 1.35);
    col += vec3(1.0, 0.97, 0.98) * max(0.0, 0.93 - l) * 0.9;
    gl_FragColor = vec4(mix(vec3(1.0), clamp(col, 0.0, 1.0), uIntensity), 1.0);
  }
`

function Aurora({ intensity, colors }: { intensity: number; colors: [string, string] }) {
  const mat = useRef<THREE.ShaderMaterial>(null)
  const { viewport } = useThree()
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2() },
      uIntensity: { value: intensity },
      uA: { value: new THREE.Color(colors[0]) },
      uB: { value: new THREE.Color(colors[1]) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useFrame((state, dt) => {
    const u = mat.current?.uniforms
    if (!u) return
    u.uTime.value += dt
    u.uMouse.value.lerp(state.pointer, 0.03)
    u.uIntensity.value = THREE.MathUtils.lerp(u.uIntensity.value, intensity, 0.04)
    u.uA.value.lerp(new THREE.Color(colors[0]), 0.03)
    u.uB.value.lerp(new THREE.Color(colors[1]), 0.03)
  })
  const w = viewport.getCurrentViewport(undefined, [0, 0, -6]).width
  const h = viewport.getCurrentViewport(undefined, [0, 0, -6]).height
  return (
    <mesh position={[0, 0, -6]} scale={[w * 1.25, h * 1.25, 1]}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={mat}
        vertexShader={auroraVertex}
        fragmentShader={auroraFragment}
        uniforms={uniforms}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  )
}

type Shape = {
  kind: 'knot' | 'ico' | 'sphere' | 'torus' | 'heart'
  position: [number, number, number]
  scale: number
  speed: number
  tint: string
}

function heartGeometry() {
  const s = new THREE.Shape()
  s.moveTo(0, -0.9)
  s.bezierCurveTo(-0.15, -0.7, -1.1, -0.2, -1.05, 0.35)
  s.bezierCurveTo(-1.0, 0.9, -0.35, 1.05, 0, 0.6)
  s.bezierCurveTo(0.35, 1.05, 1.0, 0.9, 1.05, 0.35)
  s.bezierCurveTo(1.1, -0.2, 0.15, -0.7, 0, -0.9)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.45,
    bevelEnabled: true,
    bevelThickness: 0.28,
    bevelSize: 0.22,
    bevelSegments: 12,
    curveSegments: 40,
  })
  g.center()
  return g
}

function GlassShape({ shape }: { shape: Shape }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.ShaderMaterial>(null)
  const heart = useMemo(() => (shape.kind === 'heart' ? heartGeometry() : null), [shape.kind])
  const uniforms = useMemo(
    () => ({
      uTime: { value: Math.random() * 100 },
      uTint: { value: new THREE.Color(shape.tint) },
      uBack: { value: 1 },
    }),
    [shape.tint],
  )
  useFrame((_, dt) => {
    if (mat.current) mat.current.uniforms.uTime.value += dt
    if (!ref.current) return
    ref.current.rotation.x += dt * 0.12 * shape.speed
    ref.current.rotation.y += dt * 0.18 * shape.speed
  })
  return (
    <Float speed={1.2 * shape.speed} rotationIntensity={0.6} floatIntensity={1.4}>
      <mesh ref={ref} position={shape.position} scale={shape.scale} geometry={heart ?? undefined}>
        {shape.kind === 'knot' && <torusKnotGeometry args={[0.8, 0.28, 220, 32]} />}
        {shape.kind === 'ico' && <icosahedronGeometry args={[1, 1]} />}
        {shape.kind === 'sphere' && <sphereGeometry args={[1, 64, 64]} />}
        {shape.kind === 'torus' && <torusGeometry args={[0.9, 0.32, 48, 120]} />}
        <shaderMaterial
          ref={mat}
          vertexShader={glassVertex}
          fragmentShader={glassFragment}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </Float>
  )
}

function CameraRig() {
  useFrame((state) => {
    const { camera, pointer } = state
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, pointer.x * 0.8, 0.035)
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, pointer.y * 0.5, 0.035)
    camera.lookAt(0, 0, -2)
  })
  return null
}

const LOGIN_SHAPES: Shape[] = [
  { kind: 'heart', position: [-5.2, -2.3, -2], scale: 0.85, speed: 0.8, tint: '#ffb6d3' },
  { kind: 'knot', position: [5.6, -2.4, -2.2], scale: 0.8, speed: 0.6, tint: '#d2bcff' },
  { kind: 'sphere', position: [2.6, 2.1, -2.6], scale: 0.55, speed: 1.1, tint: '#bfe6ff' },
  { kind: 'ico', position: [-1.2, 2.9, -3.4], scale: 0.55, speed: 0.9, tint: '#ffd9b8' },
  { kind: 'torus', position: [0.4, -2.9, -3.2], scale: 0.6, speed: 0.7, tint: '#ffc2dc' },
]

const APP_SHAPES: Shape[] = [
  { kind: 'heart', position: [4.6, 2.4, -3.5], scale: 0.6, speed: 0.5, tint: '#ffb6d3' },
  { kind: 'sphere', position: [-4.8, -2.4, -3.8], scale: 0.7, speed: 0.6, tint: '#c9c0ff' },
  { kind: 'torus', position: [-3.6, 2.6, -4.2], scale: 0.45, speed: 0.7, tint: '#bfe6ff' },
]

export type BackgroundMode = 'login' | 'app'

export function Background({
  mode,
  colors = ['#ffb3cf', '#bcaeff'],
}: {
  mode: BackgroundMode
  colors?: [string, string]
}) {
  const reduced = useReducedMotion()
  const mobile = MOBILE_BUILD || Capacitor.isNativePlatform()
  const [quality, setQuality] = useState(mobile ? 0.45 : 1)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  const [mapBusy, setMapBusy] = useState(false)
  const shapes = mode === 'login' ? LOGIN_SHAPES : APP_SHAPES
  // En móvil se deja el efecto, pero más liviano para no calentar el teléfono
  const sparkA = mobile ? (mode === 'login' ? 28 : 14) : mode === 'login' ? 90 : 45
  const sparkB = mobile ? (mode === 'login' ? 12 : 8) : mode === 'login' ? 40 : 20
  const pauseGpu = reduced || !visible || mapBusy

  useEffect(() => {
    const sync = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  // Mapa (MapLibre) + fondo 3D a la vez calientan mucho: pausar el fondo
  useEffect(() => {
    const check = () =>
      setMapBusy(Boolean(document.querySelector('.mapchooser, .album-map-frame')))
    check()
    const obs = new MutationObserver(check)
    obs.observe(document.body, { childList: true, subtree: true })
    return () => obs.disconnect()
  }, [])

  if (failed) return <div className="bg-fallback" aria-hidden="true" />

  return (
    <div className="bg-canvas" aria-hidden="true">
      <div className="bg-fallback" />
      <Canvas
        style={{ background: '#fff7f9' }}
        dpr={mobile ? [1, 1] : [1, quality > 0.6 ? 1.75 : 1]}
        camera={{ position: [0, 0, 6], fov: 50 }}
        gl={{
          antialias: !mobile,
          alpha: false,
          powerPreference: mobile ? 'low-power' : 'high-performance',
        }}
        scene={{ background: new THREE.Color('#fff7f9') }}
        frameloop={pauseGpu ? 'demand' : 'always'}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', () => setFailed(true))
        }}
      >
        <PerformanceMonitor
          onDecline={() => setQuality((q) => Math.max(mobile ? 0.3 : 0.4, q - 0.2))}
          onIncline={() => setQuality((q) => Math.min(mobile ? 0.55 : 1, q + 0.1))}
        />
        <Aurora intensity={mode === 'login' ? (mobile ? 0.85 : 1) : mobile ? 0.7 : 0.92} colors={colors} />
        <Sparkles count={sparkA} scale={[12, 7, 4]} size={mobile ? 2.4 : 3.2} speed={mobile ? 0.18 : 0.3} color="#ffffff" />
        <Sparkles count={sparkB} scale={[12, 7, 4]} size={mobile ? 3 : 4} speed={mobile ? 0.12 : 0.2} color="#ff9ec0" />
        {shapes.map((s, i) => (
          <GlassShape key={`${mode}-${i}`} shape={s} />
        ))}
        {!reduced && !mobile && <CameraRig />}
      </Canvas>
    </div>
  )
}
