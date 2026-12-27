import { connect } from 'react-redux';
import Component from './component';
import * as actions from './actions';
import { isWinterDecorEnabled } from '../../utils';

function mapStateToProps(state) {
  return {
    isOpen: state.settings.isOpen,
    postingMode: state.settings.postingMode,
    showImages: state.settings.showImages,
    showYoutube: state.settings.showYoutube,
    showWebm: state.settings.showWebm,
    showTelegram: state.settings.showTelegram,
    showReplies: state.settings.showReplies,
    autoplayGifs: state.settings.autoplayGifs,
    winterDecor: state.settings.winterDecor,
    showWinterDecor: isWinterDecorEnabled()
  };
}

export default connect(mapStateToProps, actions)(Component);
