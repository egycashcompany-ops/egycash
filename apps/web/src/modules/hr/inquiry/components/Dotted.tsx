// «سائق · طنطا · 15 Jun 2025»: each part keeps its own direction, so Arabic and English parts stay in
// the order they were given.
import { Fragment } from 'react';

export const Dotted = ({ parts }: { parts: readonly (string | null)[] }): JSX.Element => (
  <>
    {parts
      .filter((part) => part !== null)
      .map((part, index) => (
        <Fragment key={part}>
          {index > 0 && ' · '}
          <bdi>{part}</bdi>
        </Fragment>
      ))}
  </>
);
