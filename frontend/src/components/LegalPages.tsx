import React from "react";
import { Link } from "react-router-dom";
import Page from "./ui/Page";

const UPDATED = "Last updated 28 December 2026";
const PROJECT = "https://github.com/sandeepmehta08/Vok.ai";

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-line py-4 first:border-0 first:pt-0 last:pb-0">
    <h2 className="display mb-1.5 text-2xl">{title}</h2>
    <div className="flex flex-col gap-2 leading-relaxed">{children}</div>
  </section>
);

const List: React.FC<{ items: React.ReactNode[] }> = ({ items }) => (
  <ul className="list-disc pl-5">{items.map((item, i) => <li key={i} className="py-0.5">{item}</li>)}</ul>
);

const Contact: React.FC = () => (
  <Section title="Contact">
    <p>Vok.AI is built and run by Sandeep Mehta. To get in touch, use the <a className="text-cobalt underline underline-offset-3" href={PROJECT} target="_blank" rel="noreferrer">project page on GitHub</a>. Messages there are public, so please leave out private details.</p>
  </Section>
);

export const PrivacyPage: React.FC = () => (
  <Page title="Privacy Policy" subtitle={UPDATED} width={760}>
    <div className="panel">
      <Section title="What is stored">
        <List items={[
          "Your account: the name, email address and account ID that Google shares when you log in. Vok.AI never sees your Google password.",
          "Your voice modules: their names, questions and AI persona.",
          "Your calls: the customer's name and phone number, the time and length, the transcript, the answers and the verdict. Vok.AI does not save sound recordings.",
        ]} />
        <p>The demo needs no account. Demo data is deleted about 24 hours after you start.</p>
      </Section>
      <Section title="Who else handles it">
        <p>Vok.AI relies on these services, and each one gets only what its job needs:</p>
        <List items={[
          "Google, to log you in, to run the AI that talks, translates and judges calls, and to create some voices. The website's fonts also come from Google.",
          "Twilio, to place phone calls. It receives the phone number and the sound of the call.",
          "Deepgram, to turn speech into text and text into speech on some calls.",
          "MongoDB Atlas, Render and Vercel, to store the data and run the website.",
        ]} />
        <p>Your data is not sold and not used for advertising.</p>
      </Section>
      <Section title="In your browser">
        <p>Vok.AI keeps you logged in by saving a login key, your name and your email in your browser. Logging out removes them. Vok.AI has no advertising or tracking cookies.</p>
      </Section>
      <Section title="Deleting your data">
        <p>Deleting a call removes its record, including the phone number and transcript. Deleting a module hides it and stops it being used, but its text is kept so that older calls still make sense. To have your account and everything in it removed, please get in touch.</p>
        <p>If Vok.AI called you, the person who ordered the call decides what happens to its record, so please ask them first.</p>
      </Section>
      <Contact />
    </div>
  </Page>
);

export const TermsPage: React.FC = () => (
  <Page title="Terms of Service" subtitle={UPDATED} width={760}>
    <div className="panel">
      <Section title="What Vok.AI does">
        <p>Vok.AI phones people for you, asks the questions you wrote and suggests who is worth calling back. By using it, you agree to these terms.</p>
      </Section>
      <Section title="Calling people">
        <p>You are responsible for the calls you start. Please:</p>
        <List items={[
          "Call only people who have agreed to hear from you, and follow the calling and do-not-disturb rules that apply to them.",
          "Do not use Vok.AI to deceive, harass or threaten anyone, or to pretend to be someone else.",
          "Do not ask for passwords, one-time codes or card numbers.",
          "Do not hide that the caller is an AI.",
        ]} />
      </Section>
      <Section title="AI can be wrong">
        <p>Transcripts, translations, answers and verdicts are made by AI and can contain mistakes. Check them before you decide anything important about a person, such as whether to offer them a loan.</p>
      </Section>
      <Section title="The service">
        <p>Vok.AI is offered as it is, without a promise that it will always be available or free of errors. Real phone calls are open only to approved accounts. Access can be stopped for anyone who breaks these terms.</p>
      </Section>
      <Section title="Your data">
        <p>The <Link className="text-cobalt underline underline-offset-3" to="/privacy">Privacy Policy</Link> explains what is stored and who handles it.</p>
      </Section>
      <Contact />
    </div>
  </Page>
);
