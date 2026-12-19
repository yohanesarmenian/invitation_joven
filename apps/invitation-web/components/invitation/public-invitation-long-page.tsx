import Image from "next/image";
import type { ReactNode } from "react";
import type { PublicInvitationResponse } from "../../../../packages/api-client/src/index";
import { EventCalendar, EventCountdown } from "./event-enhancements";
import { InvitationGallery } from "./gallery";
import { VenueInformation } from "./venue-information";
import { RsvpRequestScope } from "./rsvp-request";
import type { VenueContent } from "../../src/content/venue-content";
import { weddingMedia } from "../../src/presentation/wedding-media";
import { figmaAssets } from "../../src/presentation/figma-assets";

type PublicInvitation = PublicInvitationResponse["invitation"];
type PublicInvitationEvent = PublicInvitation["events"][number];
type DisplayInvitationEvent = Pick<
  PublicInvitationEvent,
  | "id"
  | "address"
  | "googleMapsUrl"
  | "name"
  | "startsAt"
  | "endsAt"
  | "venueName"
>;

export type PublicInvitationLongPageModel = {
  displayName: PublicInvitation["displayName"];
  events: DisplayInvitationEvent[];
  greetingName: PublicInvitation["greetingName"];
  rsvpDeadlineAt: PublicInvitation["rsvpDeadlineAt"];
  rsvpRequired: PublicInvitation["rsvpRequired"];
  /** Server view of the guest RSVP; the form keeps it current after saves. */
  awaitingRsvp: boolean;
};

// `sizes` values are derived from the current CSS column widths.
const BRIDE_PHOTO = weddingMedia.bride;
const GROOM_PHOTO = weddingMedia.groom;
const COUPLE_PHOTO_SIZES =
  "(min-width: 1040px) 350px, (min-width: 700px) 34vw, 70vw";

const decorativeAssets = {
  corner: {
    file: figmaAssets.long_WatercolorBloomingFlowers1,
    width: 798,
    height: 949,
  },
  cluster: {
    file: figmaAssets.long_WatercolorBloomingFlowersCopyCopy1,
    width: 405,
    height: 353,
  },
  ornament: { file: figmaAssets.long_Objects1, width: 910, height: 918 },
  dressBloom: {
    file: figmaAssets.long_WatercolorBloomingFlowersCopyCopy21,
    width: 300,
    height: 399,
  },
  lowerBloom: {
    file: figmaAssets.long_WatercolorBloomingFlowersCopy1,
    width: 800,
    height: 531,
  },
} as const;

function Decoration({
  asset,
  className,
  sizes,
}: {
  asset: keyof typeof decorativeAssets;
  className: string;
  sizes: string;
}) {
  const source = decorativeAssets[asset];
  const renderedSizes = asset === "ornament" ? "178px" : sizes;

  return (
    <span className={`invitation-decoration ${className}`} aria-hidden="true">
      <Image
        src={source.file}
        alt=""
        width={source.width}
        height={source.height}
        sizes={renderedSizes}
        loading={className === "decoration-top" ? "eager" : "lazy"}
      />
    </span>
  );
}

// Owner-approved couple copy stays fixed. Event dates and the RSVP deadline
// are supplied by the public API.
const BRIDE = {
  name: "Angelina Desandra Adventa",
  nickname: "Venta",
  parents: ["Mr. Agus Witjaksono", "Mrs. Godeliva Yuniati"],
} as const;
const GROOM = {
  name: "Yohanes Armenian Putra",
  nickname: "Jo",
  parents: ["Mr. Eddy Frist Hamonangan Simamora", "Mrs. Entin Kartini"],
} as const;

const dressCodeSwatches = [
  { label: "Biru navy tua", color: "#11256E" },
  { label: "Biru lembut", color: "#6082FF" },
  { label: "Krem hangat", color: "#FFE8BB" },
  { label: "Abu-abu", color: "#9B9A99" },
  { label: "Hijau kebiruan", color: "#02ACA1" },
];

const invitationEventTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function PublicInvitationLongPage({
  invitation,
  rsvpForm,
  guestMessageForm,
  initialNow,
  venueContent,
}: {
  invitation: PublicInvitationLongPageModel;
  rsvpForm: ReactNode;
  guestMessageForm: ReactNode;
  initialNow: number;
  venueContent?: VenueContent;
}) {
  const guestName = invitation.greetingName ?? invitation.displayName;

  return (
    <main className="public-invitation-page" aria-labelledby="invitation-title">
      <article className="public-invitation-surface">
        <InvitationHeader guestName={guestName} />
        <CoupleSection />
        <WeddingDateSection
          events={invitation.events}
          initialNow={initialNow}
        />
        <EventsSection events={invitation.events} />
        {venueContent ? <VenueInformation content={venueContent} /> : null}
        <DressCodeSection />
        <RsvpInformationSection
          deadline={invitation.rsvpDeadlineAt}
          awaitingRsvp={invitation.awaitingRsvp}
          rsvpRequired={invitation.rsvpRequired}
        >
          {rsvpForm}
        </RsvpInformationSection>
        <GallerySection />
        <McCandlessQuoteSection />
        <GuestMessageSection>{guestMessageForm}</GuestMessageSection>
        <ClosingSection />
      </article>
    </main>
  );
}

function InvitationHeader({ guestName }: { guestName: string }) {
  return (
    <header className="invitation-section invitation-header">
      <Decoration
        asset="corner"
        className="decoration-top"
        sizes="(min-width: 700px) 96px, 48px"
      />
      <p className="section-kicker">Kepada Yth.</p>
      <h2 id="invitation-title">{guestName}</h2>
      <p>
        Dengan penuh sukacita, kami mengundang Anda untuk menyaksikan dan
        merayakan hari ketika kami dipersatukan dalam Sakramen Perkawinan.
      </p>
    </header>
  );
}

function CoupleSection() {
  return (
    <section
      className="invitation-section couple-section"
      aria-labelledby="couple-title"
    >
      <h2 id="couple-title" className="couple-section-title" lang="en">
        Bride and Groom
      </h2>
      {/* Family names and titles confirmed by the owner against Figma. */}
      <CoupleProfile
        role="Bride"
        name={BRIDE.name}
        nickname={BRIDE.nickname}
        parents={BRIDE.parents}
        mediaSide="left"
      />
      <CoupleProfile
        role="Groom"
        name={GROOM.name}
        nickname={GROOM.nickname}
        parents={GROOM.parents}
        mediaSide="right"
      />
    </section>
  );
}

function CoupleProfile({
  role,
  name,
  nickname,
  parents,
  mediaSide,
}: {
  role: string;
  name: string;
  nickname: string;
  parents: readonly [string, string];
  mediaSide: "left" | "right";
}) {
  const titleId = `${role.toLowerCase()}-title`;
  const media = (
    <div className="couple-portrait" aria-hidden="true">
      <div className="couple-media-slot">
        <Image
          src={role === "Bride" ? BRIDE_PHOTO : GROOM_PHOTO}
          alt=""
          fill
          sizes={COUPLE_PHOTO_SIZES}
          loading="lazy"
        />
      </div>
      {role === "Bride" && (
        <Decoration asset="corner" className="portrait-bloom" sizes="84px" />
      )}
    </div>
  );
  const copy = (
    <div className="couple-copy">
      <p className="couple-role" lang="en">
        The {role}
      </p>
      <h3 id={titleId}>
        {name} <span className="couple-nickname">({nickname})</span>
      </h3>
      <p className="couple-family-label">
        {role === "Bride" ? "Putri dari" : "Putra dari"}
      </p>
      <p className="couple-family-names">
        {parents[0]}
        <br />
        {"& "}
        {parents[1]}
      </p>
    </div>
  );

  return (
    <section
      className={`couple-profile couple-profile-${role.toLowerCase()}`}
      aria-labelledby={titleId}
      data-invitation-reveal
    >
      {mediaSide === "left" ? media : copy}
      {mediaSide === "left" ? copy : media}
    </section>
  );
}

function WeddingDateSection({
  events,
  initialNow,
}: {
  events: DisplayInvitationEvent[];
  initialNow: number;
}) {
  const dates = events.flatMap((event) =>
    event.startsAt && Number.isFinite(Date.parse(event.startsAt))
      ? [Date.parse(event.startsAt)]
      : [],
  );
  if (dates.length === 0) return null;
  const date = new Date(Math.min(...dates));
  const day = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    timeZone: "Asia/Jakarta",
  }).format(date);
  const label = new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(date);
  return (
    <section
      className="invitation-section wedding-date-section"
      aria-labelledby="wedding-date-title"
      data-invitation-reveal
    >
      <Decoration
        asset="lowerBloom"
        className="date-sprig date-sprig-top"
        sizes="108px"
      />
      <Decoration
        asset="lowerBloom"
        className="date-sprig date-sprig-bottom"
        sizes="108px"
      />
      <div className="date-emblem" aria-hidden="true">
        <span />
      </div>
      <p className="section-kicker">Tanggal Pernikahan</p>
      <div className="wedding-date-divider" aria-hidden="true" />
      <p className="wedding-date-day">{day}</p>
      <h2 id="wedding-date-title">{label}</h2>
      <EventCountdown events={events} initialNow={initialNow} />
    </section>
  );
}

function EventsSection({ events }: { events: DisplayInvitationEvent[] }) {
  if (events.length === 0) {
    return null;
  }

  return (
    <section
      className="invitation-section events-section"
      aria-labelledby="events-title"
    >
      <h2 id="events-title">Momen Istimewa</h2>
      <div className="event-list">
        {events.map((event, index) => (
          <EventSection
            key={`${event.name}-${index}`}
            event={event}
            index={index}
          />
        ))}
      </div>
    </section>
  );
}

function EventSection({
  event,
  index,
}: {
  event: DisplayInvitationEvent;
  index: number;
}) {
  const { timeLabel, endLabel, endDate } = eventSchedule(event);
  const titleId = `event-title-${index + 1}`;

  return (
    <section className="event-card" aria-labelledby={titleId}>
      <div className="event-time-block">
        <span className="event-number" aria-hidden="true">
          {String(index + 1).padStart(2, "0")}
        </span>
        <EventIcon name={event.name} />
      </div>
      <div className="event-detail-block">
        <h3 id={titleId}>{event.name}</h3>
        {event.startsAt ? (
          <p>
            <strong>{formatEventDate(event.startsAt)}</strong>
          </p>
        ) : null}
        {timeLabel ? (
          <p className="event-schedule-time">
            <time dateTime={event.startsAt ?? undefined}>{timeLabel}</time>
            {endLabel ? (
              <>
                {"–"}
                <time dateTime={event.endsAt ?? undefined}>
                  {endLabel}
                  {endDate ? ` (${endDate})` : ""}
                </time>
              </>
            ) : null}{" "}
            WIB
          </p>
        ) : null}
        {event.venueName ? (
          <p className="event-venue">{event.venueName}</p>
        ) : null}
        {event.address ? <address>{event.address}</address> : null}
        <div className="event-actions">
          {event.googleMapsUrl ? (
            <a
              className="map-link"
              href={event.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Buka di Google Maps
            </a>
          ) : null}
          <EventCalendar event={event} />
        </div>
      </div>
      {index === 0 ? (
        <Decoration
          asset="ornament"
          className="decoration-event"
          sizes="78px"
        />
      ) : null}
    </section>
  );
}

// The public contract has no event-kind field. Recognize explicit names only;
// an unfamiliar name gets a neutral calendar, never an icon inferred by order.
function EventIcon({ name }: { name: string }) {
  const kind = /\b(reception|resepsi)\b/i.test(name)
    ? "celebration"
    : /\b(matrimony|ceremony|pemberkatan|sakramen pernikahan|akad)\b/i.test(
          name,
        )
      ? "rings"
      : "calendar";
  return (
    <svg
      className="event-icon"
      data-event-icon={kind}
      aria-hidden="true"
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "rings" ? (
        <>
          <circle cx="12" cy="19" r="8" />
          <circle cx="22" cy="19" r="7" />
          <path d="m9 6 3-3 3 3-3 5Z" />
        </>
      ) : kind === "celebration" ? (
        <>
          <path d="m5 4 10 3-3 10a5 5 0 0 1-9-3Zm5 15-2 8m-4-1 8 2m15-24-10 3 3 10a5 5 0 0 0 9-3Zm-5 15 2 8m4-1-8 2M5 11l8 2m6 0 8-2M16 1v3" />
        </>
      ) : (
        <>
          <rect x="4" y="7" width="24" height="22" rx="2" />
          <path d="M4 13h24M10 3v8m12-8v8M10 19h4m4 0h4m-12 5h4" />
        </>
      )}
    </svg>
  );
}

function DressCodeSection() {
  return (
    <section
      className="invitation-section dress-code-section"
      aria-labelledby="dress-code-title"
      data-invitation-reveal
    >
      <Decoration
        asset="dressBloom"
        className="decoration-dress-right"
        sizes="(min-width: 412px) 64px, 16vw"
      />
      <h2 id="dress-code-title" lang="en">
        Dress Code
      </h2>
      <p>Busana formal, modern, nasional, atau batik</p>
      <span className="figma-dress-palette" aria-hidden="true">
        <Image
          src={figmaAssets.long_DressCodeColors}
          alt=""
          width={307}
          height={47}
        />
      </span>
      <ul
        className="dress-swatch-list visually-hidden"
        aria-label="Referensi warna busana"
      >
        {dressCodeSwatches.map((swatch) => (
          <li key={swatch.color}>
            <span
              className="dress-swatch"
              style={{ backgroundColor: swatch.color }}
              aria-hidden="true"
            />
            <span>{swatch.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RsvpInformationSection({
  deadline,
  awaitingRsvp,
  rsvpRequired,
  children,
}: {
  deadline: string | null;
  awaitingRsvp: boolean;
  rsvpRequired: boolean;
  children: ReactNode;
}) {
  const deadlineLabel = formatDeadlineLabel(deadline);

  return (
    <section
      className="invitation-section rsvp-information-section"
      aria-labelledby={rsvpRequired ? "rsvp-title" : undefined}
    >
      <Decoration
        asset="cluster"
        className="decoration-rsvp-left"
        sizes="(min-width: 412px) 126px, 31vw"
      />
      {rsvpRequired ? (
        <RsvpRequestScope
          initiallyOpen={awaitingRsvp}
          heading={
            <h2 id="rsvp-title" tabIndex={-1}>
              Konfirmasi Kehadiran &amp; Informasi Makanan
            </h2>
          }
          request={
            <>
              <p className="figma-rsvp-intro">
                Mohon konfirmasi kehadiran Anda agar kami dapat mengatur
                persiapan tempat dan hidangan dengan baik.
              </p>
              {deadlineLabel ? (
                <p className="rsvp-reply-date">
                  Paling lambat{" "}
                  <time dateTime={deadline!}>{deadlineLabel}</time>.
                </p>
              ) : null}
            </>
          }
        >
          {children}
        </RsvpRequestScope>
      ) : (
        <div className="rsvp-section-copy">
          <p className="rsvp-welcome">Kami menantikan kehadiran Anda.</p>
        </div>
      )}
      <div className="rsvp-decoration-band" aria-hidden="true">
        <span className="rsvp-bouquet">
          <Decoration
            asset="lowerBloom"
            className="bouquet-stem"
            sizes="68px"
          />
          <Decoration asset="corner" className="bouquet-bloom" sizes="40px" />
        </span>
      </div>
    </section>
  );
}

function GallerySection() {
  return (
    <section
      className="invitation-section gallery-section"
      aria-labelledby="gallery-title"
      data-invitation-reveal
    >
      <h2 id="gallery-title" lang="en">
        Our Photos
      </h2>
      <div className="gallery-divider" aria-hidden="true">
        <Decoration
          asset="corner"
          className="decoration-gallery"
          sizes="50px"
        />
      </div>
      <InvitationGallery />
      <div className="gallery-scripture">
        <blockquote lang="id">
          <p>Kita mengasihi, karena Allah lebih dahulu mengasihi kita.</p>
          <cite>1 Yohanes 4:19</cite>
        </blockquote>
      </div>
    </section>
  );
}

function McCandlessQuoteSection() {
  return (
    <section
      className="invitation-section quote-section"
      data-invitation-reveal
    >
      <Image
        className="quote-photograph"
        src={weddingMedia.quoteBackdrop}
        alt=""
        fill
        sizes="100vw"
        loading="lazy"
      />
      <blockquote lang="en">
        <p>Happiness is only real when shared</p>
        <cite>Christopher McCandless</cite>
      </blockquote>
      <Decoration
        asset="lowerBloom"
        className="decoration-lower"
        sizes="(min-width: 412px) 144px, 35vw"
      />
    </section>
  );
}

function GuestMessageSection({ children }: { children: ReactNode }) {
  return (
    <section
      className="invitation-section guest-message-section"
      aria-labelledby="message-title"
    >
      {children}
    </section>
  );
}

function ClosingSection() {
  return (
    <footer
      className="invitation-section invitation-footer"
      lang="en"
      data-invitation-reveal
    >
      <Decoration
        asset="ornament"
        className="decoration-closing"
        sizes="78px"
      />
      <span className="closing-monogram" aria-hidden="true">
        Y<span>&amp;</span>A
      </span>
      <p className="closing-copy">See you at the Wedding!</p>
      <p className="closing-credit">
        Handcrafted with love by Angelina &amp; Yohanes
      </p>
    </footer>
  );
}

const deadlineFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatDeadlineLabel(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(
    deadlineFormatter
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return (
    parts.day +
    " " +
    parts.month +
    " " +
    parts.year +
    " pukul " +
    parts.hour +
    "." +
    parts.minute +
    " WIB"
  );
}

const eventDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

function formatEventDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? eventDateFormatter.format(date)
    : null;
}

function formatInvitationEventTime(value: string | null): string | null {
  if (value === null) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const parts = invitationEventTimeFormatter.formatToParts(date);
  const hour = parts.find((part) => part.type === "hour")?.value;
  const minute = parts.find((part) => part.type === "minute")?.value;

  if (hour === undefined || minute === undefined) {
    return null;
  }

  return `${hour}.${minute}`;
}

function eventSchedule({
  startsAt,
  endsAt,
}: Pick<DisplayInvitationEvent, "startsAt" | "endsAt">) {
  const timeLabel = formatInvitationEventTime(startsAt);
  const endLabel =
    startsAt && endsAt && Date.parse(endsAt) > Date.parse(startsAt)
      ? formatInvitationEventTime(endsAt)
      : null;
  const endDate =
    endLabel && startsAt && endsAt ? formatEventDate(endsAt) : null;
  return {
    timeLabel,
    endLabel,
    endDate:
      endDate && startsAt && endDate !== formatEventDate(startsAt)
        ? endDate
        : null,
  };
}

/** The RSVP form offers only events that ask for a reply; event details still list every event. */
export function rsvpFormEvents(events: PublicInvitationEvent[]) {
  return events
    .filter((event) => event.rsvpRequired)
    .map((event) => ({
      id: event.id,
      name: event.name,
      slug: event.slug,
      schedule: attendanceSchedule(event),
    }));
}

function attendanceSchedule(
  event: Pick<DisplayInvitationEvent, "startsAt" | "endsAt">,
) {
  const { timeLabel, endLabel, endDate } = eventSchedule(event);
  if (!timeLabel) return undefined;
  return `${timeLabel}${endLabel ? `–${endLabel}` : ""} WIB${endDate ? ` (${endDate})` : ""}`;
}
