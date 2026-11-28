import * as React from "react";
import {
  Html,
  Head,
  Preview,
  Body,
  Container,
  Section,
  Heading,
  Text,
  Link,
} from "@react-email/components";
import { EmailSwimmerProfileCard } from "./email-swimmer-profile-card";

interface SessionChangedEmailProps {
  swimmerName?: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
  personaTitle?: string | null;
  personaEmoji?: string | null;
  sessionTitle?: string;
  newDateStr?: string;
  newTimeStr?: string;
  newLocation?: string;
  previousDateStr?: string;
  previousTimeStr?: string;
  previousLocation?: string;
  changeNote?: string;
  portalUrl?: string;
  optOutUrl?: string;
}

export default function SessionChangedEmail({
  swimmerName = "Swimmer",
  nickname,
  avatarUrl,
  avatarColor = "ocean",
  personaTitle = "Squad Athlete Pass",
  personaEmoji = "🏊",
  sessionTitle = "Saturday Morning Squad",
  newDateStr = "Saturday, November 7, 2026",
  newTimeStr = "07:00 AM – 08:30 AM",
  newLocation = "Sugathadasa Stadium Swimming Pool, Colombo",
  previousDateStr,
  previousTimeStr,
  previousLocation,
  changeNote = "Session schedule details were updated by the Squad Coach.",
  portalUrl = "https://swimtrack.example.com/portal#pool-radar",
  optOutUrl = "https://swimtrack.example.com/reminders/opt-out",
}: SessionChangedEmailProps) {
  const firstName = nickname || swimmerName;

  return (
    <Html lang="en">
      <Head />
      <Preview>
        🔄 Schedule Updated: {sessionTitle} ({newDateStr} · {newTimeStr})
      </Preview>
      <Body style={mainStyle}>
        <Container style={containerStyle}>
          <Section style={headerStyle}>
            <Text style={brandStyle}>SWIMTRACK</Text>
            <Text style={taglineStyle}>The Aquatic Control Room</Text>
          </Section>

          <Section style={cardStyle}>
            <Section style={badgeWrapStyle}>
              <Text style={badgeStyle}>🔄 SCHEDULE UPDATE NOTICE</Text>
            </Section>

            <Heading style={headingStyle}>Swimming Session Updated</Heading>

            <EmailSwimmerProfileCard
              swimmerName={swimmerName}
              nickname={nickname}
              avatarUrl={avatarUrl}
              avatarColor={avatarColor}
              personaTitle={personaTitle}
              personaEmoji={personaEmoji}
              subtitle="Personal Schedule Update Notification"
            />

            <Text style={greetingStyle}>Hi {firstName},</Text>
            <Text style={paragraphStyle}>
              The coach just updated the details for our upcoming swimming session. Please review
              the updated schedule below:
            </Text>

            {changeNote && (
              <Section style={alertBoxStyle}>
                <Text style={alertNoteStyle}>
                  <strong>What Changed:</strong> {changeNote}
                </Text>
              </Section>
            )}

            <Section style={infoBoxStyle}>
              <Text style={infoTitleStyle}>{sessionTitle}</Text>
              <Text style={infoRowStyle}>
                <strong>Updated Date:</strong> {newDateStr}
                {previousDateStr && previousDateStr !== newDateStr ? (
                  <span style={oldValueStyle}> (was {previousDateStr})</span>
                ) : null}
              </Text>
              <Text style={infoRowStyle}>
                <strong>Updated Time:</strong> {newTimeStr}
                {previousTimeStr && previousTimeStr !== newTimeStr ? (
                  <span style={oldValueStyle}> (was {previousTimeStr})</span>
                ) : null}
              </Text>
              <Text style={infoRowStyle}>
                <strong>Pool Location:</strong> {newLocation}
                {previousLocation && previousLocation !== newLocation ? (
                  <span style={oldValueStyle}> (was {previousLocation})</span>
                ) : null}
              </Text>
            </Section>

            {portalUrl && (
              <Section style={{ textAlign: "center", margin: "24px 0 20px 0" }}>
                <Link href={portalUrl} style={buttonStyle}>
                  📍 Open My Swimmer Pass &amp; Pool Radar 🏊 &rarr;
                </Link>
              </Section>
            )}

            <Text style={paragraphStyle}>
              Please adjust your arrival time accordingly. Can&apos;t make the updated time? Open
              your Swimmer Pass at least <strong>60 minutes before start</strong> to report an
              excused absence.
            </Text>
          </Section>

          <Section style={footerStyle}>
            <Text style={footerTextStyle}>
              Automated schedule update dispatched via SwimTrack.
            </Text>
            {optOutUrl && (
              <Text style={footerTextStyle}>
                To stop receiving these notifications,{" "}
                <Link href={optOutUrl} style={linkStyle}>
                  manage your reminder preferences
                </Link>
                .
              </Text>
            )}
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const mainStyle: React.CSSProperties = {
  backgroundColor: "#F2FAFC",
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  padding: "40px 10px",
  color: "#071B2B",
};

const containerStyle: React.CSSProperties = {
  maxWidth: "560px",
  margin: "0 auto",
  backgroundColor: "#FFFFFF",
  borderRadius: "16px",
  overflow: "hidden",
  border: "1px solid #D1EBF3",
};

const headerStyle: React.CSSProperties = {
  backgroundColor: "#071B2B",
  padding: "24px 32px",
  textAlign: "center",
};

const brandStyle: React.CSSProperties = {
  color: "#22C7D8",
  fontSize: "20px",
  fontWeight: 800,
  letterSpacing: "3px",
  margin: 0,
};

const taglineStyle: React.CSSProperties = {
  color: "#86c2e7",
  fontSize: "12px",
  margin: "4px 0 0 0",
};

const cardStyle: React.CSSProperties = {
  padding: "32px",
};

const badgeWrapStyle: React.CSSProperties = {
  marginBottom: "10px",
};

const badgeStyle: React.CSSProperties = {
  display: "inline-block",
  backgroundColor: "#FEF3C7",
  color: "#92400E",
  border: "1px solid #FCD34D",
  borderRadius: "999px",
  padding: "4px 12px",
  fontSize: "11px",
  fontWeight: 800,
  letterSpacing: "0.4px",
  margin: 0,
};

const headingStyle: React.CSSProperties = {
  fontSize: "22px",
  fontWeight: 800,
  color: "#071B2B",
  margin: "0 0 16px 0",
};

const greetingStyle: React.CSSProperties = {
  fontSize: "16px",
  fontWeight: 700,
  color: "#102A3B",
  margin: "0 0 10px 0",
};

const paragraphStyle: React.CSSProperties = {
  fontSize: "15px",
  lineHeight: "24px",
  color: "#2b6f9d",
  margin: "0 0 20px 0",
};

const alertBoxStyle: React.CSSProperties = {
  backgroundColor: "#FFFBEB",
  borderLeft: "4px solid #F59E0B",
  borderRadius: "8px",
  padding: "14px 18px",
  marginBottom: "18px",
};

const alertNoteStyle: React.CSSProperties = {
  fontSize: "14px",
  color: "#78350F",
  margin: 0,
  lineHeight: "20px",
};

const infoBoxStyle: React.CSSProperties = {
  backgroundColor: "#F2FAFC",
  borderLeft: "4px solid #22C7D8",
  borderRadius: "8px",
  padding: "16px 20px",
  marginBottom: "24px",
};

const infoTitleStyle: React.CSSProperties = {
  fontSize: "17px",
  fontWeight: 800,
  color: "#071B2B",
  margin: "0 0 8px 0",
};

const infoRowStyle: React.CSSProperties = {
  fontSize: "14px",
  lineHeight: "22px",
  color: "#173b54",
  margin: "4px 0",
};

const oldValueStyle: React.CSSProperties = {
  color: "#64748B",
  textDecoration: "line-through",
  fontSize: "12px",
};

const buttonStyle: React.CSSProperties = {
  backgroundColor: "#22C7D8",
  color: "#071B2B",
  padding: "14px 26px",
  borderRadius: "12px",
  fontWeight: 800,
  fontSize: "14px",
  textDecoration: "none",
  display: "inline-block",
  textAlign: "center",
  boxSizing: "border-box",
  boxShadow: "0 4px 14px rgba(34, 199, 216, 0.35)",
};

const footerStyle: React.CSSProperties = {
  backgroundColor: "#eef6fc",
  padding: "20px 32px",
  textAlign: "center",
  borderTop: "1px solid #D1EBF3",
};

const footerTextStyle: React.CSSProperties = {
  fontSize: "12px",
  color: "#4496cc",
  margin: "4px 0",
};

const linkStyle: React.CSSProperties = {
  color: "#0284c7",
  textDecoration: "underline",
};
