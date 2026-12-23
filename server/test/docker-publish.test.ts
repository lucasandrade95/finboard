import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const readRoot = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

interface Step {
  uses?: string
  with?: Record<string, unknown>
}

interface Job {
  if?: string
  needs?: string[]
  permissions?: Record<string, string>
  strategy?: { matrix: { target: string[] } }
  steps: Step[]
}

interface Workflow {
  permissions: Record<string, string>
  jobs: Record<string, Job> & { publish: Job }
}

interface Compose {
  services: Record<string, { image: string; build: { target: string } }>
}

const workflow = parse(readRoot('.github/workflows/ci.yml')) as Workflow
const compose = parse(readRoot('docker-compose.yml')) as Compose
const { publish, ...otherJobs } = workflow.jobs
const targets = publish.strategy?.matrix.target ?? []

function stepInputs(action: string) {
  const step = publish.steps.find(({ uses }) => uses?.startsWith(`${action}@`))
  if (!step?.with) throw new Error(`publish sem o passo ${action}`)
  return step.with
}

describe('publicação das imagens no GHCR', () => {
  it('só publica em push na main, nunca em pull request', () => {
    expect(publish.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'")
  })

  it('espera todos os outros jobs do CI passarem', () => {
    expect([...(publish.needs ?? [])].sort()).toEqual(Object.keys(otherJobs).sort())
  })

  it('dá escrita em packages apenas ao job que publica', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(publish.permissions).toEqual({ contents: 'read', packages: 'write' })
    for (const job of Object.values(otherJobs)) expect(job.permissions).toBeUndefined()
  })

  it('publica cada serviço do compose a partir de um estágio que existe no Dockerfile', () => {
    const stages = [...readRoot('Dockerfile').matchAll(/^FROM \S+ AS (\S+)$/gm)].map((m) => m[1])
    const composeTargets = Object.values(compose.services).map(({ build }) => build.target)

    expect([...targets].sort()).toEqual(composeTargets.sort())
    expect(stages).toEqual(expect.arrayContaining(targets))
    expect(stepInputs('docker/build-push-action')).toMatchObject({
      target: '${{ matrix.target }}',
      push: true,
    })
  })

  it('o compose baixa os mesmos nomes e tags que o CI publica', () => {
    const { images, tags } = stepInputs('docker/metadata-action')
    expect(String(tags).trim().split('\n')).toEqual([
      'type=raw,value=latest',
      'type=sha,format=long',
    ])

    for (const { image, build } of Object.values(compose.services)) {
      const published = String(images)
        .replace('${{ github.repository }}', 'lucasandrade95/finboard')
        .replace('${{ matrix.target }}', build.target)
      expect(image).toBe(`${published}:\${FINBOARD_TAG:-latest}`)
    }
  })
})
