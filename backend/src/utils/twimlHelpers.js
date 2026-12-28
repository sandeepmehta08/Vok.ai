import twilio from 'twilio';

export const createTwiMLResponse = () => new twilio.twiml.VoiceResponse();

/** Connect the call's audio, both ways, to our WebSocket. */
export const addMediaStream = (twiml, baseUrl) => {
  const url = `${baseUrl.replace(/^http/, 'ws').replace(/\/$/, '')}/api/streams/twilio`;
  twiml.connect().stream({ url });
};
