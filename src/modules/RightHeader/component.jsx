import AppBar from '@mui/material/AppBar';
import Toolbar from '@mui/material/Toolbar';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import React, { Component } from 'react';
import MarqueeText from '../MarqueeText/component';
import { formatDate } from '../../utils';
import { Component as HeaderMenu } from '../HeaderMenu';
import ThemeToggle from './ThemeToggle';

// eslint-disable-next-line react/prefer-stateless-function
export default class RightHeader extends Component {
  render() {
    const { topic, online, logDate } = this.props;
    const loading = !logDate && !topic;

    return (
      <AppBar position='static' className='right-header'>
        <Toolbar>
          <IconButton
            color='inherit'
            className='right-header__playlist-mode-switch'
            onClick={this.props.togglePlaylistMode}
            title='Плейлист'
          >
            <QueueMusicIcon />
          </IconButton>
          <div className='right-header__content'>
            {loading ? (
              <Skeleton animation='wave' variant='text' width={200} className='right-header__skeleton' />
            ) : (
              <MarqueeText className='topic'>
                {logDate ? `Вы просматриваете логи за ${formatDate(logDate)}` : topic}
              </MarqueeText>
            )}
            {!logDate && (
              <div className='online'>
                {loading ? (
                  <Skeleton animation='wave' variant='text' width={120} className='right-header__skeleton' />
                ) : (
                  `Сейчас онлайн: ${online}`
                )}
              </div>
            )}
          </div>
          <ThemeToggle />
          <HeaderMenu
            ignoreClear={this.props.ignoreClear}
            openSettings={this.props.openSettings}
            openLogPicker={this.props.openLogPicker}
            openBanManager={this.props.openBanManager}
            openVisitorStats={this.props.openVisitorStats}
            openAdminLogin={this.props.openAdminLogin}
            displayAdminControls={this.props.displayAdminControls}
          />
        </Toolbar>
      </AppBar>
    );
  }
}
