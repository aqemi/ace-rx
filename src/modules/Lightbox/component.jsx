import React, { useState, useEffect } from 'react';
import clsx from 'clsx';
import Backdrop from '@mui/material/Backdrop';
import CircularProgress from '@mui/material/CircularProgress';
import BrokenImageIcon from '@mui/icons-material/BrokenImage';

export default function Lightbox({ image, video, close }) {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (image) {
      setLoading(true);
      setFailed(false);
    }
  }, [image]);

  const handleLoad = () => setLoading(false);

  const handleError = () => {
    setLoading(false);
    setFailed(true);
  };

  let content = null;

  if (image) {
    content = (
      <img
        className={clsx('lightbox__image', { 'lightbox__image--hidden': loading || failed })}
        src={image}
        alt=''
        onLoad={handleLoad}
        onError={handleError}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }

  if (video) {
    content = (
      <video controls autoPlay onClick={(e) => e.stopPropagation()}>
        <source src={video} type='video/webm' />
      </video>
    );
  }

  return (
    <Backdrop className='lightbox' open={Boolean(image || video)} onClick={close}>
      {content}
      {loading && <CircularProgress size={100} />}
      {failed && <BrokenImageIcon className='lightbox__broken' />}
    </Backdrop>
  );
}
