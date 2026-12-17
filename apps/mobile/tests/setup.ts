const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
});

// Provide a global fetch stub for all unit tests.
global.fetch = fetchMock as any;

declare global {
  // eslint-disable-next-line no-var
  var __fetchMock: jest.Mock;
}

global.__fetchMock = fetchMock;

export {};
