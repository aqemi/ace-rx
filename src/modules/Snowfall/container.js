import { connect } from 'react-redux';
import Component from './component';
import { isWinterDecorEnabled } from '../../utils';

function mapStateToProps(state) {
  return {
    enabled: isWinterDecorEnabled() && state.settings.winterDecor
  };
}

export default connect(mapStateToProps)(Component);
