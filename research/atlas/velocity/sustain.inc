    if(getenv("VEL_PROGRESS")){
        const int caps[]={8,16,32,64};
        p.n_predict=caps[request<4?request:0];
    }
    std::cerr<<"VEL_FRAME "<<request<<std::endl;
