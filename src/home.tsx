import type { ReactNode } from 'react';
import { outline } from './layout';
import type { Footprint } from './layout';
import { initialPlan, wallPoint } from './plan';
import type { KitchenPlan } from './plan';
import './home.css';

export interface KitchenTemplate {
  name: string;
  description: string;
  modules: Footprint[];
}

interface ProjectCard {
  name: string;
  plan: KitchenPlan;
  modules: Footprint[];
}

export function KitchenMark() {
  return <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <path d="M4 7h28v25H21v-9H4zM4 15h28M12 7v16M21 7v16M21 23h11" />
    <rect x="14" y="9" width="5" height="4" rx="1" />
  </svg>;
}

const steps = [
  ['Размеры комнаты', 'Задайте длину и ширину', 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M3 12h18m-15-3-3 3 3 3m12-6 3 3-3 3'],
  ['Проёмы', 'Укажите окно и дверь', 'M4 21V4h8m0 17H4m8 0 7-3V4l-7-2zm2-8h1'],
  ['Расстановка', 'Разместите модули кухни', 'M3 3h18v18h-7V10H3zm6 0v7m5 5h7m-7-5h7'],
  ['Проверка и экспорт', 'Проверьте и скачайте план', 'M9 12l2 2 4-5m4 3v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2'],
] as const;

function Thumbnail({ plan, modules }: { plan: KitchenPlan; modules: Footprint[] }) {
  const { length, width } = plan.room;
  if (!(length > 0 && width > 0)) return null;
  const lineWidth = Math.min(length, width) / 32;
  return <svg className="home-thumbnail" viewBox={`-100 -100 ${length + 200} ${width + 200}`} aria-hidden="true">
    <rect className="thumb-room" width={length} height={width} strokeWidth={lineWidth} />
    {modules.flatMap((module, index) => outline(module).map((part, i) =>
      <rect key={`${index}-${i}`} className={module.model?.type === 'fridge' || module.model?.type === 'dishwasher' ? 'thumb-appliance' : 'thumb-module'}
        x={part.x} y={part.y} width={part.width} height={part.height} strokeWidth={lineWidth / 3} />))}
    {(['window', 'door'] as const).map(kind => {
      const opening = plan.openings[kind];
      const start = wallPoint(plan.room, opening.wall, opening.offset);
      const end = wallPoint(plan.room, opening.wall, opening.offset + opening.width);
      return <line key={kind} className={`thumb-${kind}`} x1={start.x} y1={start.y} x2={end.x} y2={end.y} strokeWidth={lineWidth} />;
    })}
  </svg>;
}

export function Home({ drawing, templates, projects, onStart, onExample, onTemplate, onProject }: {
  drawing: ReactNode;
  templates: KitchenTemplate[];
  projects: ProjectCard[];
  onStart: () => void;
  onExample: () => void;
  onTemplate: (template: KitchenTemplate) => void;
  onProject: (name: string) => void;
}) {
  return <div className="planner-home" id="top">
    <header className="home-header">
      <div className="home-container home-header-inner">
        <a className="home-brand" href="#top"><KitchenMark />Планировщик кухни</a>
        <nav className="home-nav" aria-label="Навигация">
          <a href="#templates">Шаблоны</a>
          <a href="#projects">Мои проекты</a>
          <a href="#guide">Справка</a>
        </nav>
        <button type="button" className="home-button home-primary" onClick={onStart}>Начать планировать</button>
      </div>
    </header>
    <main>
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-container home-hero-inner">
          <div className="home-intro">
            <h1 id="home-title">Спланируйте кухню под свои размеры</h1>
            <p>Расставьте модули, проверьте размеры и получите готовый план.</p>
            <div className="home-actions">
              <button type="button" className="home-button home-primary" onClick={onStart}>Начать планировать</button>
              <button type="button" className="home-button" onClick={onExample}>Попробовать на примере</button>
            </div>
          </div>
          <figure className="home-preview">
            <figcaption><strong>Г-образная кухня</strong><span>Вид сверху</span></figcaption>
            <div className="home-configurator">
              <div className="home-properties">
                <strong>Комната</strong>
                <dl><dt>Длина</dt><dd>4200 мм</dd><dt>Ширина</dt><dd>3200 мм</dd></dl>
                <strong>Модули</strong>
                <dl><dt>Мойка</dt><dd>600 × 560 мм</dd></dl>
              </div>
              <div className="home-plan">{drawing}</div>
            </div>
            <div className="home-check"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="m6 10 3 3 5-6" /></svg>Ошибок нет</div>
          </figure>
        </div>
      </section>
      <section id="guide" className="home-guide" aria-label="Как спланировать кухню">
        <ol className="home-container home-steps">
          {steps.map(([title, description, path]) => <li key={title}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
            <div><strong>{title}</strong><span>{description}</span></div>
          </li>)}
        </ol>
      </section>
      <section id="templates" className="home-container home-section" aria-labelledby="template-title">
        <h2 id="template-title">Шаблоны</h2>
        <div className="home-cards">
          {templates.map(template => <button type="button" className="home-card" key={template.name} onClick={() => onTemplate(template)}>
            <span className="home-card-art"><Thumbnail plan={initialPlan} modules={template.modules} /></span>
            <strong>{template.name}</strong><span>{template.description}</span>
          </button>)}
        </div>
      </section>
      <section id="projects" className="home-container home-section home-projects" aria-labelledby="projects-title">
        <h2 id="projects-title">Мои проекты</h2>
        {projects.length ? <div className="home-cards">
          {projects.map(project => <button type="button" className="home-card" key={project.name} onClick={() => onProject(project.name)}>
            <span className="home-card-art"><Thumbnail plan={project.plan} modules={project.modules} /></span>
            <strong>{project.name}</strong>
          </button>)}
        </div> : <p>Сохраните вариант в редакторе, и он появится здесь.</p>}
      </section>
    </main>
    <footer className="home-footer"><div className="home-container">
      <a className="home-brand" href="#top"><KitchenMark />Планировщик кухни</a>
      <a href="#guide">Справка</a>
    </div></footer>
  </div>;
}
