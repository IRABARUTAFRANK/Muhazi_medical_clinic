import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  CalendarDays,
  Clock,
  FlaskConical,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  CATEGORY_FILTERS,
  CLINIC,
  CLINIC_HOURS,
  CLINIC_PROFILE,
  LANGS,
  formatPhone,
  hoursRows,
  isOpen247,
  startOfDay,
  telHref,
  whatsappHref,
} from '@mmc/shared'
import { ScheduleBoard } from '@/components/calendar/schedule-board'
import { buttonVariants } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { EmailText } from '@/components/public/email-text'
import { SiteFooter } from '@/components/public/site-footer'
import { SiteNav, Wrap } from '@/components/public/site-nav'
import {
  bookedFor,
  useBookedSlots,
  useClinicInfo,
  useClinicStatus,
  usePayers,
  usePractitioners,
  useServiceLines,
  type ClinicStatus,
} from '@/lib/api/public'
import { appNow } from '@/lib/clock'
import { useCountUp, useReveal } from '@/lib/motion'
import { usePageMeta } from '@/lib/page-meta'
import { cn } from '@/lib/utils'
import { RequestForm } from './request-form'
import { SignInCard } from './sign-in-card'

/*
 * The public homepage (0247), in the look of the clinic's Figma design ("Clinic Dashboard
 * Design", HomePage): a calm off-white page, deep navy text, teal for what acts, serif display
 * headings (Georgia) over DM Sans, generous space and one clear action per section. Every word,
 * number, hour and phone on it is the clinic's own (Settings → Clinic profile, the service
 * lines, the insurers, the doctors' calendars): nothing of the design's sample text is kept.
 * The sections, in the order of the header's links: hero (the clinic's picture in the arched
 * frame), the figures, staff sign-in, services, the doctors' week, booking, insurance, hours and
 * location, a closing call to book.
 */
const kicker = 'eyebrow mb-3 block'
const h2 =
  'm-0 font-serif text-[clamp(30px,4vw,44px)] leading-[1.1] font-normal tracking-[-0.03em] [text-wrap:balance] text-[var(--brand-navy)]'
const lead = 'm-0 max-w-[640px] text-base leading-relaxed text-ink-3'
const section = 'scroll-mt-[56px] py-16 pc:py-[88px]'

export function LandingPage() {
  const { t } = useTranslation()
  usePageMeta({
    title: t('seo.landingTitle'),
    description: t('seo.landingDescription'),
    index: true,
  })
  const rootRef = useReveal<HTMLDivElement>()
  const now = appNow()

  const { data: practitioners = [] } = usePractitioners()
  const { data: lines = [] } = useServiceLines()
  const { data: payers = [] } = usePayers()
  const { data: info } = useClinicInfo()
  // the clinic works with insurers (Settings → Insurance, an active insurer)
  const insurance = info?.insurance ?? false
  const profile = info?.profile ?? CLINIC_PROFILE
  const hours = info?.hours ?? CLINIC_HOURS
  const { data: booked } = useBookedSlots(startOfDay(now), 21)
  const { data: status } = useClinicStatus(hours)

  const weekdaySpan = hours.days['1']
  const hoursLabel = isOpen247(hours)
    ? '24/7'
    : weekdaySpan
      ? `${weekdaySpan[0]}–${weekdaySpan[1]}`
      : '—'

  return (
    <div
      ref={rootRef}
      className="theme-public text-ink flex min-h-dvh flex-col bg-[#fbfdfc] text-base leading-normal"
    >
      <SiteNav current="landing" />
      <Hero status={status} phone={profile.phone} hoursLabel={hoursLabel} insurance={insurance} />

      {/* THE FIGURES: the clinic's own counts */}
      <Wrap>
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 border-b border-[#e2eae8] py-8 sm:flex sm:flex-wrap sm:gap-0">
          <CountFigure to={lines.length} label={t('landing.stats.serviceLines')} />
          <Figure value={hoursLabel} label={t('landing.stats.hours')} />
          {insurance && payers.length > 0 && (
            <CountFigure to={payers.length} label={t('landing.stats.insurers')} />
          )}
          <CountFigure to={LANGS.length} label={t('landing.stats.languages')} />
        </div>
      </Wrap>

      {/* STAFF SIGN-IN: the navy panel, the form on white inside it */}
      <section className="py-12">
        <Wrap>
          <div
            className="pc:grid-cols-[minmax(0,1fr)_minmax(0,420px)] pc:gap-12 pc:p-10 grid items-center gap-6 rounded-[14px] bg-[#11394a] p-5 text-white shadow-[0_20px_45px_rgba(15,51,66,.18)] sm:p-8"
            data-reveal
          >
            <div className="min-w-0">
              <span className="eyebrow mb-3 block !text-[#71cabc]">{t('landing.signin.sub')}</span>
              <h2 className="m-0 font-serif text-[clamp(26px,3.2vw,36px)] leading-[1.12] font-normal tracking-[-0.02em]">
                {t('landing.signin.title')}
              </h2>
              <p className="mt-3 mb-0 max-w-[460px] text-[15px] leading-relaxed text-[#a9c1c9]">
                {t('landing.signin.note')}
              </p>
            </div>
            <SignInCard />
          </div>
        </Wrap>
      </section>

      {/* SERVICES */}
      <section id="services" className={section}>
        <Wrap className="flex flex-col gap-10">
          <SectionHead
            kicker={t('nav.services')}
            title={t('landing.services.title')}
            lead={t('landing.services.lead')}
          />
          {/* one joined table of cells, as in the design: a line between the cells, none around
              the last ones (the grid is pulled 1 px past the frame that clips it) */}
          <div
            className="overflow-hidden rounded-xl border border-[#e0e9e6] bg-white shadow-[0_10px_35px_rgba(26,66,68,.04)]"
            data-reveal
          >
            <div className="pc:grid-cols-3 -mr-px -mb-px grid grid-cols-1 sm:grid-cols-2">
              {lines.map((s) => (
                <Link
                  key={s.id}
                  to="/book"
                  search={{ category: s.id }}
                  className="text-ink group flex min-w-0 flex-col gap-4 border-r border-b border-[#e5ecea] p-6 no-underline transition-colors duration-200 hover:bg-[#f6faf8] focus-visible:bg-[#f6faf8] focus-visible:outline-none sm:p-7"
                >
                  <span className="inline-flex size-11 flex-none items-center justify-center rounded-[10px] bg-[#e9f5f2] text-[#258174]">
                    <Icon name={s.icon} size={21} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <h3 className="m-0 text-[17px] leading-snug font-bold text-[#1d3b47]">
                      {t(`services.${s.id}.name`)}
                    </h3>
                    <p className="text-ink-3 m-0 text-sm leading-relaxed">
                      {t(`services.${s.id}.desc`)}
                    </p>
                  </span>
                  {/* Prices are not published; the clinic gives them at reception. */}
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#1f7469]">
                    {t('landing.services.book')}
                    <ArrowRight
                      size={14}
                      aria-hidden="true"
                      className="transition-transform duration-200 group-hover:translate-x-0.5"
                    />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </Wrap>
      </section>

      {/* FIND A DOCTOR */}
      <section id="doctors" className={cn(section, 'bg-[#f6faf8]')}>
        <Wrap className="flex flex-col gap-8">
          <SectionHead
            kicker={t('nav.findDoctor')}
            title={t('landing.doctors.title')}
            lead={t('landing.doctors.lead')}
          />
          <div className="flex flex-wrap items-center gap-2" data-reveal data-delay="1">
            {CATEGORY_FILTERS.map((c) => (
              <Link
                key={c}
                to="/book"
                search={{ category: c === 'all' ? undefined : c }}
                className="text-ink-2 hover:border-primary hover:bg-primary-tint hover:text-primary inline-flex min-h-10 max-w-full items-center rounded-lg border border-[#dbe6e3] bg-white px-3.5 py-1 text-[13px] leading-tight font-semibold no-underline transition-colors"
              >
                {t(`categories.${c}`)}
              </Link>
            ))}
            <Link to="/book" className={cn(outlineButton, 'sm:ml-auto')}>
              {t('landing.doctors.openCalendar')}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div
            className="rounded-[14px] border border-[#e0e9e6] bg-white p-4 shadow-[0_10px_35px_rgba(26,66,68,.04)] sm:p-5"
            data-reveal
            data-delay="2"
          >
            {practitioners.length === 0 ? (
              <p className="text-ink-2 m-0 flex items-center gap-3 py-4 text-[15px]">
                <CalendarDays size={22} aria-hidden="true" className="text-primary flex-none" />
                {t('landing.doctors.noneYet', { phone: profile.phone })}
              </p>
            ) : (
              <ScheduleBoard
                variant="public"
                now={now}
                bookedFor={(p) => bookedFor(booked, p)}
                doctors={practitioners.map((p) => ({ p }))}
                action={({ p }) => (
                  <Link
                    to="/book"
                    search={{ category: p.cats[0], doctor: p.code }}
                    className={buttonVariants({ variant: 'primary', size: 'sm' })}
                  >
                    {t('landing.doctors.book')}
                  </Link>
                )}
              />
            )}
          </div>
        </Wrap>
      </section>

      {/* HOW TO BOOK */}
      <section id="book" className={section}>
        <Wrap className="pc:grid-cols-2 grid items-start gap-12">
          <div className="flex flex-col gap-7" data-reveal>
            <div>
              <span className={kicker}>{t('nav.book')}</span>
              <h2 className={h2}>{t('landing.book.title')}</h2>
              <p className={cn(lead, 'mt-4')}>{t('landing.book.lead')}</p>
            </div>
            <Step n={1} title={t('landing.book.step1Title')} body={t('landing.book.step1')} />
            <Step n={2} title={t('landing.book.step2Title')} body={t('landing.book.step2')} />
            <Step n={3} title={t('landing.book.step3Title')} body={t('landing.book.step3')} />
          </div>
          <div data-reveal data-delay="1">
            <RequestForm />
          </div>
        </Wrap>
      </section>

      {/* INSURANCE */}
      <section id="insurance" className={cn(section, 'bg-[#f6faf8]')}>
        <Wrap className="flex flex-col gap-8">
          {insurance && payers.length > 0 ? (
            <>
              <SectionHead
                kicker={t('nav.insurance')}
                title={t('landing.insurance.title')}
                lead={t('landing.insurance.lead')}
              />
              {/* every insurer at once, standing still: nothing to wait for */}
              <ul className="m-0 flex list-none flex-wrap gap-2.5 p-0" data-reveal data-delay="1">
                {payers.map((name) => (
                  <li
                    key={name}
                    className="inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-lg border border-[#dbe6e3] bg-white px-4 py-1.5 text-sm leading-tight font-semibold text-[#264550]"
                  >
                    <ShieldCheck
                      size={16}
                      className="flex-none text-[#258174]"
                      aria-hidden="true"
                    />
                    {name}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="flex flex-col items-start gap-4" data-reveal>
              <span className={cn(kicker, 'mb-0')}>{t('nav.insurance')}</span>
              <span className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#cfe3de] bg-[#e9f5f2] px-3 py-1.5 text-[13px] font-semibold text-[#1f7469]">
                <ShieldCheck size={16} className="flex-none" aria-hidden="true" />
                {t('landing.insurance.soonPill')}
              </span>
              <h2 className={h2}>{t('landing.insurance.soonTitle')}</h2>
              <p className={lead}>{t('landing.insurance.soonLead')}</p>
            </div>
          )}
        </Wrap>
      </section>

      {/* HOURS & LOCATION */}
      <section id="visit" className={cn(section, 'bg-[#eaf4f1]')}>
        <Wrap className="flex flex-col gap-10">
          <div className="pc:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] pc:gap-x-20 grid items-center gap-10">
            <div className="min-w-0" data-reveal>
              <span className={kicker}>{t('nav.visit')}</span>
              <h2 className={h2}>{t('landing.visit.mapTitle')}</h2>
              <p className={cn(lead, 'mt-4')}>
                {profile.name}
                <br />
                {profile.sector}, {profile.district} · {profile.province}, {profile.country}
              </p>
              <ul className="mt-7 mb-7 grid list-none gap-4 p-0">
                <Contact
                  icon={Phone}
                  label={t('landing.visit.callUs')}
                  href={telHref(profile.phone)}
                >
                  <span className="tabular-nums">{formatPhone(profile.phone)}</span>
                </Contact>
                <Contact
                  icon={MessageCircle}
                  label={t('landing.visit.whatsappUs')}
                  href={whatsappHref(profile.whatsapp)}
                  external
                >
                  <span className="tabular-nums">{formatPhone(profile.whatsapp)}</span>
                </Contact>
                <Contact
                  icon={Mail}
                  label={t('landing.visit.emailUs')}
                  href={`mailto:${profile.email}`}
                >
                  <EmailText email={profile.email} />
                </Contact>
              </ul>
              <a href={CLINIC.mapsUrl} target="_blank" rel="noreferrer" className={outlineButton}>
                <MapPin size={17} aria-hidden="true" />
                {t('landing.visit.mapCta')}
              </a>
            </div>

            {/* the opening hours on the navy card */}
            <div
              className="min-w-0 rounded-[14px] bg-[#11394a] p-6 text-white shadow-[0_20px_45px_rgba(15,51,66,.18)] sm:p-8"
              data-reveal
              data-delay="1"
            >
              <StatusLine status={status} />
              <h3 className="mt-3 mb-4 font-serif text-[28px] leading-tight font-normal">
                {t('landing.visit.hours')}
              </h3>
              <dl className="m-0 text-[15px] tabular-nums">
                {hoursRows(hours).map((h) => (
                  <div
                    key={h.key}
                    className="flex flex-wrap justify-between gap-x-5 gap-y-0.5 border-b border-white/10 py-3"
                  >
                    <dt className="text-[#a9c1c9]">{t(`landing.visit.${h.key}`)}</dt>
                    <dd className="m-0 font-semibold">
                      {h.allDay ? t('landing.visit.allDay') : h.time}
                    </dd>
                  </div>
                ))}
              </dl>
              <a
                href={telHref(profile.phone)}
                className="mt-5 flex items-center gap-3 rounded-[9px] bg-white/[0.06] p-3 text-[#71cabc] no-underline transition-colors hover:bg-white/10"
              >
                <Phone size={19} aria-hidden="true" className="flex-none" />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="text-[12px] text-[#a9c1c9]">{t('landing.visit.callUs')}</span>
                  <strong className="text-[15px] text-white tabular-nums">
                    {formatPhone(profile.phone)}
                  </strong>
                </span>
              </a>
            </div>
          </div>

          <div
            className="relative min-h-[320px] overflow-hidden rounded-[14px] border border-[#d5e5e0] bg-[#dfe9e6]"
            data-reveal
            data-delay="2"
          >
            <iframe
              title={t('landing.visit.mapAria')}
              src={CLINIC.mapsEmbedUrl}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
              className="absolute inset-0 h-full w-full border-0"
            />
          </div>
        </Wrap>
      </section>

      {/* A CLOSING CALL TO BOOK: the teal band with its ring */}
      <section className="pc:py-[88px] py-14">
        <Wrap>
          <div
            className="pc:px-14 pc:py-12 relative flex flex-wrap items-center justify-between gap-x-12 gap-y-6 overflow-hidden rounded-[14px] bg-[#157f75] px-6 py-9 text-white"
            data-reveal
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-28 -bottom-40 size-[270px] rounded-full border-[55px] border-white/[0.06]"
            />
            <div className="relative min-w-[min(260px,100%)] flex-1">
              <span className="eyebrow mb-2 block !text-[#b5ebe2]">{t('nav.book')}</span>
              <h2 className="m-0 font-serif text-[clamp(26px,3.4vw,34px)] leading-[1.15] font-normal tracking-[-0.02em]">
                {t('app.tagline')}
              </h2>
              <p className="mt-2 mb-0 max-w-[560px] text-[15px] leading-relaxed text-[#d3efea]">
                {t('landing.book.lead')}
              </p>
            </div>
            <Link
              to="/book"
              className="relative inline-flex min-h-12 max-w-full items-center gap-2.5 rounded-lg bg-white px-5 py-2 text-[15px] leading-tight font-bold text-[#146f67] no-underline transition-shadow duration-200 hover:shadow-[0_8px_18px_rgba(7,67,61,.25)] focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
            >
              {t('landing.ctaBook')}
              <ArrowRight size={18} aria-hidden="true" className="flex-none" />
            </Link>
          </div>
        </Wrap>
      </section>

      <SiteFooter />
    </div>
  )
}

/** The outlined button of the public pages (the design's secondary): teal words in a teal line. */
const outlineButton =
  'inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-[#86b8ae] bg-transparent px-4 py-1.5 text-[14px] leading-tight font-bold text-[#176f67] no-underline transition-colors duration-200 hover:bg-white focus-visible:ring-2 focus-visible:ring-[#158277]/30 focus-visible:outline-none'

/** A section's heading as the design lays it out: the small teal line and the serif title at
 *  the left, the explaining sentence at the right on a wide screen (under the title otherwise). */
function SectionHead({
  kicker: k,
  title,
  lead: l,
}: {
  kicker: string
  title: string
  lead: ReactNode
}) {
  return (
    <div
      className="pc:flex-row pc:items-end pc:justify-between pc:gap-16 flex flex-col gap-4"
      data-reveal
    >
      <div className="min-w-0">
        <span className={kicker}>{k}</span>
        <h2 className={h2}>{title}</h2>
      </div>
      <p className={cn(lead, 'pc:max-w-[440px] pc:pb-1')}>{l}</p>
    </div>
  )
}

/* ---------- hero ---------- */

function Hero({
  status,
  phone,
  hoursLabel,
  insurance,
}: {
  status: ClinicStatus | undefined
  phone: string
  hoursLabel: string
  insurance: boolean
}) {
  const { t } = useTranslation()
  return (
    <section className="relative overflow-clip bg-[#f1f7f5]">
      <Wrap className="pc:grid-cols-[minmax(0,1fr)_minmax(380px,0.82fr)] pc:gap-x-16 pc:py-16 grid items-center gap-y-12 py-12">
        <div className="anim-rise relative z-[2] flex max-w-[620px] flex-col">
          <div className="mb-5 flex items-center gap-2 text-[12px] leading-tight font-bold tracking-[0.1em] text-[#33766d] uppercase">
            <span aria-hidden="true" className="h-0.5 w-5 flex-none bg-[#43a494]" />
            {t('app.place')}
          </div>
          <h1 className="m-0 font-serif text-[clamp(42px,5.6vw,72px)] leading-[1.02] font-normal tracking-[-0.045em] text-[#102f3e]">
            {t('landing.heroTitle1')}
            <br />
            <em className="font-normal text-[#168277] italic">{t('landing.heroTitle2')}</em>
          </h1>
          <p className="mt-6 mb-7 max-w-[560px] text-[17px] leading-[1.7] text-[#566d77]">
            {t('landing.heroLead')}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <Link
              to="/book"
              className={cn(
                buttonVariants({ variant: 'primary', size: 'xl' }),
                'min-h-12 gap-3 rounded-lg px-5',
              )}
            >
              {t('landing.ctaBook')}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <a
              href={telHref(phone)}
              className="group flex items-center gap-2.5 text-inherit no-underline"
            >
              <span className="inline-flex size-11 flex-none items-center justify-center rounded-full border border-[#d8e5e2] bg-white/70 text-[#2f766d] transition-colors group-hover:bg-white">
                <Phone size={17} aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] text-[#63777f]">{t('landing.visit.callUs')}</span>
                <strong className="text-[16px] text-[#264550] tabular-nums">
                  {formatPhone(phone)}
                </strong>
              </span>
            </a>
          </div>
          <div className="mt-8 flex flex-wrap gap-2.5">
            <Fact
              icon={insurance ? ShieldCheck : Wallet}
              label={t(insurance ? 'landing.badges.insurance' : 'landing.badges.payment')}
            />
            <Fact icon={CalendarDays} label={t('landing.badges.days')} />
          </div>
        </div>

        {/* The clinic's own picture in the design's arched frame, a pale disc behind it, the
            open state and the laboratory's promise as the two small cards over its edges. */}
        <div className="anim-rise pc:min-h-[490px] relative mx-auto flex w-full max-w-[440px] items-center justify-center [animation-delay:.15s]">
          <span
            aria-hidden="true"
            className="pc:block absolute top-4 -right-20 hidden size-[390px] rounded-full bg-[#d5ebe5]"
          />
          <div className="relative z-[1] aspect-[4/5] w-[min(400px,86%)] overflow-hidden rounded-[46%_46%_14px_14px] bg-[#d5ebe5] shadow-[0_22px_45px_rgba(26,73,77,.14)]">
            <picture>
              <source media="(max-width: 760px)" srcSet="/hero-small.jpg" />
              <img
                src="/hero.jpg"
                alt=""
                fetchPriority="high"
                className="block h-full w-full object-cover object-[72%_55%]"
              />
            </picture>
          </div>
          <div className="pc:-left-4 absolute top-[14%] left-0 z-[3] flex max-w-[78%] items-center gap-2.5 rounded-[10px] bg-white/95 py-2.5 pr-4 pl-2.5 shadow-[0_12px_30px_rgba(24,66,72,.14)]">
            <span className="inline-flex size-9 flex-none items-center justify-center rounded-lg bg-[#e4f3ef] text-[#247c70]">
              <Clock size={18} aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="text-[12px] text-[#63777f]">{t('landing.visit.hours')}</span>
              <strong className="text-[14px] text-[#284650]">
                {status ? statusText(status, t) : hoursLabel}
              </strong>
            </span>
          </div>
          <div className="pc:-right-4 absolute right-0 bottom-[12%] z-[3] flex max-w-[78%] items-center gap-2.5 rounded-[10px] bg-[#12394a] px-4 py-3 text-[#7bd1c3] shadow-[0_12px_30px_rgba(12,42,55,.2)]">
            <FlaskConical size={18} aria-hidden="true" className="flex-none" />
            <strong className="text-[14px] leading-tight text-white">
              {t('landing.badges.lab')}
            </strong>
          </div>
          <span
            aria-hidden="true"
            className="pc:block absolute -right-8 bottom-1 hidden size-[85px] bg-[radial-gradient(#2b8d81_1.5px,transparent_1.5px)] bg-[length:10px_10px] opacity-35"
          />
        </div>
      </Wrap>
    </section>
  )
}

type TFn = (key: string, opts?: Record<string, unknown>) => string

/** "Open now · closes 20:00", with how many wait now when the clinic counts them. */
function statusText(status: ClinicStatus, t: TFn) {
  const text = status.open
    ? status.closesAt === '24:00'
      ? t('landing.status.open24')
      : t('landing.status.open', { closes: status.closesAt ?? '' })
    : t('landing.status.closed', { opens: status.opensAt ?? '' })
  // how many wait now (joined today); no waiting time: an average of open queues was not one
  const wait =
    status.open && status.live && status.waiting > 0
      ? ` · ${t('landing.status.waiting', { count: status.waiting })}`
      : ''
  return text + wait
}

/** The open state above the hours on the navy card: a breathing dot while the clinic is open. */
function StatusLine({ status }: { status: ClinicStatus | undefined }) {
  const { t } = useTranslation()
  if (!status) return null
  return (
    <span className="flex items-center gap-2 text-[13px] leading-tight font-bold text-[#71cabc]">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 flex-none rounded-full',
          status.open ? 'pulse-ring bg-[#71cabc] text-[#71cabc]' : 'bg-[#9bb3bd]',
        )}
      />
      {statusText(status, t)}
    </span>
  )
}

/** A small standing fact under the hero's actions (how to pay, the opening days). */
function Fact({ icon: IconComponent, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg border border-[#d8e5e2] bg-white/70 px-3 py-1.5 text-[13px] leading-tight font-semibold text-[#3d5964]">
      <IconComponent size={15} className="flex-none text-[#258174]" aria-hidden="true" />
      {label}
    </span>
  )
}

/** One figure of the strip under the hero: the number in the serif teal, its words beside it. */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 sm:flex-1 sm:basis-[220px] sm:px-6 sm:[&+*]:border-l sm:[&+*]:border-[#e2eae8] sm:[&:first-child]:pl-0">
      <strong className="font-serif text-[30px] leading-[1.25] font-normal whitespace-nowrap text-[#157f75] tabular-nums">
        {value}
      </strong>
      <span className="text-ink-3 min-w-0 text-[13px] leading-snug">{label}</span>
    </div>
  )
}

function CountFigure({ to, label }: { to: number; label: string }) {
  const value = useCountUp(to)
  return <Figure value={String(value)} label={label} />
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <div className="flex items-start gap-4">
      <span className="inline-flex size-10 flex-none items-center justify-center rounded-[10px] bg-[#e9f5f2] font-serif text-[19px] text-[#1f7469]">
        {n}
      </span>
      <span className="min-w-0">
        <b className="block text-base text-[#1d3b47]">{title}</b>
        <span className="text-ink-3 text-[15px] leading-relaxed">{body}</span>
      </span>
    </div>
  )
}

/** One way to reach the clinic: the icon in teal, what it is, then the number or the address. */
function Contact({
  icon: IconComponent,
  label,
  href,
  external,
  children,
}: {
  icon: LucideIcon
  label: string
  href: string
  external?: boolean
  children: ReactNode
}) {
  return (
    <li className="flex items-start gap-3">
      <IconComponent size={21} className="mt-0.5 flex-none text-[#248176]" aria-hidden="true" />
      <a
        href={href}
        {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
        className="flex min-w-0 flex-col leading-snug text-inherit no-underline hover:underline"
      >
        <span className="text-ink-3 text-[13px]">{label}</span>
        <strong className="min-w-0 text-[16px] text-[#264550]">{children}</strong>
      </a>
    </li>
  )
}
